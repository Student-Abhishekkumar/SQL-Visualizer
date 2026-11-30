import type { QueryExecutionResult, StatementType } from '../../types/query'
import type { SQLiteDatabase } from '../../services/database/sqliteService'
import { SqlExecutionError, hasExecutableSql } from '../../services/database/sqliteService'
import { isMutatingStatementType } from '../../services/sql/statementTypes'

export interface QueryExecutionEnvironment {
  getLiveDatabase: () => SQLiteDatabase | null
  getActiveDatabaseId: () => string | null
  persistActiveDatabase: (db: SQLiteDatabase) => Promise<boolean>
  onStart: () => void
  isLive: (db: SQLiteDatabase) => boolean
  refreshWorkspace: () => void
}

export interface QueryExecutionOutcome {
  result: QueryExecutionResult
  publish: boolean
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
