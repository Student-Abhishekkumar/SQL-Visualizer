import type { ColumnMeta } from './sqliteAffinity'

export interface TableData {
  columns: string[]
  rows: unknown[][]
  columnMeta?: (ColumnMeta | null)[]
}
