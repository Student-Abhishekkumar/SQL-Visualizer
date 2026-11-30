import { EditorLoadingFallback } from './EditorLoadingFallback'
import { useEffect, useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import { setSchemaAccessor, setupMonaco, monaco } from '../../app/monacoSetup'
import { useDatabaseStore } from '../../store/databaseStore'
import { useEditorStore } from '../../store/editorStore'
import { useUIStore } from '../../store/uiStore'

interface SQLEditorSurfaceProps {
  value: string
  onChange: (value: string) => void
  onRun: () => void
}

export function SQLEditorSurface({ value, onChange, onRun }: SQLEditorSurfaceProps) {
  const theme = useUIStore((state) => state.theme)
  const schema = useDatabaseStore((state) => state.schema)
  const stageHighlight = useEditorStore((state) => state.stageHighlight)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  const onRunRef = useRef(onRun)

  useEffect(() => {
    onRunRef.current = onRun
  }, [onRun])

  useEffect(() => {
    setupMonaco()
  }, [])

  useEffect(() => {
    setSchemaAccessor(() => schema?.tables ?? [])
  }, [schema])

  useEffect(() => {
    editorRef.current?.updateOptions({
      quickSuggestions: true,
    })
  }, [])

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor
    decorationsRef.current = editor.createDecorationsCollection([])
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      onRunRef.current()
    })
    applyHighlight(useEditorStore.getState().stageHighlight)
  }

  const applyHighlight = (
    highlight: { start: number; end: number; stage: string } | null,
  ): void => {
    const editor = editorRef.current
    const decorations = decorationsRef.current
    if (editor === null || decorations === null) return
    const model = editor.getModel()
    if (model === null) return
    if (highlight === null) {
      decorations.set([])
      return
    }
    const { start, end } = highlight
    if (start < 0 || end <= start || end > model.getValueLength()) {
      decorations.set([])
      return
    }
    const range = monaco.Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end))
    decorations.set([
      {
        range,
        options: {
          className: 'clause-highlight-monaco',
          overviewRuler: {
            color:
              getComputedStyle(document.documentElement)
                .getPropertyValue('--accent')
                .trim() || '#2563eb',
            position: monaco.editor.OverviewRulerLane.Right,
          },
        },
      },
    ])
    editor.revealRangeInCenterIfOutsideViewport(range, monaco.editor.ScrollType.Smooth)
  }

  useEffect(() => {
    applyHighlight(stageHighlight)
  }, [stageHighlight, value, theme])

  return (
    <div className="h-full min-h-0 w-full">
      <Editor
        language="sql"
        theme={`sqlviz-${theme}`}
        value={value}
        onChange={(next) => onChange(next ?? '')}
        onMount={handleMount}
        options={{
          fontSize: 13.5,
          lineHeight: 1.6,
          fontLigatures: false,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          wordWrap: 'on',
          tabSize: 2,
          tabFocusMode: true,
          ariaLabel: 'SQL query editor',
          renderLineHighlight: 'line',
          padding: { top: 12, bottom: 12 },
          lineNumbersMinChars: 3,
          bracketPairColorization: { enabled: true },
          matchBrackets: 'always',
          autoClosingBrackets: 'languageDefined',
          quickSuggestions: { other: true, comments: false, strings: false },
          suggestOnTriggerCharacters: true,
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
        }}
        loading={<EditorLoadingFallback />}
      />
    </div>
  )
}

export default SQLEditorSurface
