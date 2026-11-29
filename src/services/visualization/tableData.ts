import type { ColumnMeta } from './sqliteAffinity'

/**
 * A table's data as read from the database.
 *
 * This neutral contract is shared by the simulator, correlation analysis
 * and the real SQLite table reader. Keeping it outside `simulator.ts`
 * lets those modules depend on the data shape without importing the
 * whole simulation engine (and without a circular import).
 */
export interface TableData {
  /** Column names in table order. */
  columns: string[]
  /** Row values aligned with `columns`. */
  rows: unknown[][]
  /**
   * Declared affinity/collation per column, aligned with `columns`.
   * Optional so fixtures without schema metadata keep the historical
   * behaviour (no comparison-time affinity conversion, BINARY collation).
   */
  columnMeta?: (ColumnMeta | null)[]
}
