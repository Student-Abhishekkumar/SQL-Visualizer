import type { QueryExecutionResult, StatementType } from '../../types/query'
import type { SQLiteDatabase } from '../../services/database/sqliteService'
import { SqlExecutionError, hasExecutableSql } from '../../services/database/sqliteService'
import { isMutatingStatementType } from '../../services/sql/statementTypes'

/**
 * Application use case: execute the editor's SQL against the active
 * database and persist any committed changes.
 *
 * The store supplies the workspace ports (live connection lookup,
 * persistence, schema refresh) so this module owns orchestration while
 * remaining independent of Zustand. Stale-connection handling is part
 * of the contract: a database switch during execution must never
 * publish the old result into the new workspace.
 */

export interface QueryExecutionEnvironment {
  /** Current live SQLite connection, or null before initialization. */
  getLiveDatabase: () => SQLiteDatabase | null
  /** Id of the active database, or null when none is open. */
  getActiveDatabaseId: () => string | null
  /** Persist the committed bytes; false means the snapshot was not saved. */
  persistActiveDatabase: (db: SQLiteDatabase) => Promise<boolean>
  /** Called once input and a live connection are confirmed, before execution. */
  onStart: () => void
  /** True when `db` is still the workspace's live connection. */
  isLive: (db: SQLiteDatabase) => boolean
  /** Refresh schema and cached metadata for the still-live database. */
  refreshWorkspace: () => void
}

export interface QueryExecutionOutcome {
  result: QueryExecutionResult
  /** Whether the result belongs in the workspace's `lastResult`. */
  publish: boolean
  /**
   * Whether execution had started (and therefore `isExecuting` must be
   * cleared). Early validation failures never flip the busy flag.
   */
  finish: boolean
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function rejectedResult(
  sql: string,
  startedAt: number,
  databaseId: string | undefined,
  error: string,
): QueryExecutionResult {
  return {
    success: false,
    query: sql,
    columns: [],
    rows: [],
    rowCount: 0,
    executionTime: performance.now() - startedAt,
    statementType: 'UNKNOWN' as StatementType,
    statements: [],
    databaseId,
    error,
    committed: false,
    rolledBack: false,
    persistencePending: false,
  }
}

export async function executeQuery(
  sql: string,
  environment: QueryExecutionEnvironment,
): Promise<QueryExecutionOutcome> {
  const startedAt = performance.now()
  const databaseId = environment.getActiveDatabaseId() ?? undefined

  if (!hasExecutableSql(sql)) {
    return {
      result: rejectedResult(
        sql,
        startedAt,
        databaseId,
        'No SQL statement to execute. Write a query or pick an example first.',
      ),
      publish: true,
      finish: false,
    }
  }

  const db = environment.getLiveDatabase()
  if (!db) {
    return {
      result: rejectedResult(
        sql,
        startedAt,
        databaseId,
        'No database is open. Create or open one from the database selector.',
      ),
      publish: true,
      finish: false,
    }
  }

  environment.onStart()
  try {
    const statements = db.executeBatch(sql)
    const executionTime = performance.now() - startedAt

    const primary =
      statements.find((statement) => statement.hasResultSet) ??
      statements[statements.length - 1] ??
      null

    const result: QueryExecutionResult = {
      success: true,
      query: sql,
      columns: primary?.columns ?? [],
      rows: primary?.rows ?? [],
      rowCount: primary?.rowCount ?? 0,
      executionTime,
      statementType: statements[0]?.statementType ?? 'UNKNOWN',
      statements,
      databaseId,
      committed: true,
      rolledBack: false,
      persistencePending: false,
    }

    // Persist schema-affecting/data changes and refresh the explorer.
    const mutating = statements.some((statement) =>
      isMutatingStatementType(statement.statementType),
    )
    if (mutating) {
      let persistenceError: string | null = null
      try {
        const persisted = await environment.persistActiveDatabase(db)
        if (!persisted) persistenceError = 'The database snapshot could not be saved.'
      } catch (error) {
        persistenceError = messageOf(error, 'The database snapshot could not be saved.')
      }

      // Refresh committed schema even when durable persistence fails.
      const stillLive = environment.isLive(db)
      if (stillLive) environment.refreshWorkspace()

      if (persistenceError !== null) {
        const pending: QueryExecutionResult = {
          ...result,
          success: false,
          committed: true,
          rolledBack: false,
          persistencePending: true,
          persistenceError,
          error: `SQLite committed, but persistence failed: ${persistenceError} The committed changes remain in memory and can be saved by retrying persistence.`,
        }
        return { result: pending, publish: stillLive, finish: true }
      }
    }

    // A database switch during execution must not surface this result
    // in the new database's workspace.
    return {
      result,
      publish: environment.isLive(db),
      finish: true,
    }
  } catch (error) {
    const executionTime = performance.now() - startedAt
    const sqliteError = error instanceof SqlExecutionError ? error : null
    const message = sqliteError
      ? sqliteError.message
      : error instanceof Error
        ? error.message
        : String(error)

    const rolledBack = sqliteError?.rolledBack === true
    const result: QueryExecutionResult = {
      success: false,
      query: sql,
      columns: [],
      rows: [],
      rowCount: 0,
      executionTime,
      statementType: 'UNKNOWN' as StatementType,
      statements: [],
      databaseId,
      error: sqliteError?.rollbackError ?? (rolledBack ? `Batch rolled back: ${message}` : message),
      errorStatementIndex: sqliteError?.statementIndex,
      committed: false,
      rolledBack,
      persistencePending: false,
    }
    return {
      result,
      publish: environment.isLive(db),
      finish: true,
    }
  }
}
