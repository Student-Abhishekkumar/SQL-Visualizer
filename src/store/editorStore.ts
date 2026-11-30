import { create } from 'zustand'
import { DEFAULT_QUERY } from '../domain/examples/exampleQueries'

interface EditorState {
  content: string
  stageHighlight: { start: number; end: number; stage: string } | null
  setContent: (content: string) => void
  loadQuery: (sql: string) => void
  setStageHighlight: (highlight: { start: number; end: number; stage: string } | null) => void
  clear: () => void
}

export const useEditorStore = create<EditorState>()((set) => ({
  content: DEFAULT_QUERY,
  stageHighlight: null,
  setContent: (content) => set({ content, stageHighlight: null }),
  loadQuery: (sql) => set({ content: sql, stageHighlight: null }),
  setStageHighlight: (highlight) => set({ stageHighlight: highlight }),
  clear: () => set({ content: '', stageHighlight: null }),
}))
