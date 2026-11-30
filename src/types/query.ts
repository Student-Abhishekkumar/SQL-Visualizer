export type StatementType =
  | 'SELECT'
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'CREATE'
  | 'DROP'
  | 'ALTER'
  | 'REPLACE'
  | 'PRAGMA'
  | 'BEGIN'
  | 'COMMIT'
  | 'ROLLBACK'
  | 'VACUUM'
  | 'ANALYZE'
  | 'EXPLAIN'
  | 'UNKNOWN'

export interface StatementResult {
  statement: string
  statementType: StatementType
  columns: string[]
  rows: Record<string, unknown>[]
  values: unknown[][]
  rowCount: number
  rowsModified: number | null
  hasResultSet: boolean
  executionTime: number
}

export interface QueryExecutionResult {
  success: boolean
  query: string
  columns: string[]
  rows: Record<string, unknown>[]
  rowCount: number
  executionTime: number
  statementType: StatementType
  statements: StatementResult[]
  error?: string
  errorStatementIndex?: number
  databaseId?: string
  committed?: boolean
  rolledBack?: boolean
  persistencePending?: boolean
  persistenceError?: string
}

export interface HistoryEntry {
  id: string
  sql: string
  timestamp: number
  success: boolean
  executionTime: number
  rowCount: number
  statementType: StatementType
  databaseId?: string
}

export interface SavedQuery {
  id: string
  name: string
  sql: string
  createdAt: number
  databaseId?: string
}
