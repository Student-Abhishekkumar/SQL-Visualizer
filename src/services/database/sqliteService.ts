import type { Database, InitSqlJsStatic, SqlJsStatic } from 'sql.js'
import type { StatementResult } from '../../types/query'
import { classifyStatementType, isMutatingStatementType } from '../sql/statementTypes'
import { hasExecutableContent, splitStatements } from '../../utils/queryHelpers'

export class SqlExecutionError extends Error {
  readonly statementIndex: number
  readonly rolledBack: boolean
  readonly rollbackError?: string

  constructor(
    message: string,
    statementIndex: number,
    rolledBack = false,
    rollbackError?: string,
  ) {
    super(message)
    this.name = 'SqlExecutionError'
    this.statementIndex = statementIndex
    this.rolledBack = rolledBack
    this.rollbackError = rollbackError
  }
}

function isTransactionControlStatement(sql: string): boolean {
  const stripped = sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim()
  return /^(?:BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|END)(?:\s|$)/i.test(stripped)
}

type SqlJsModule = { default: InitSqlJsStatic }

export type SqlJsConfig = Parameters<InitSqlJsStatic>[0]

let sqlJsSingleton: Promise<SqlJsStatic> | null = null
let sqlJsModulePromise: Promise<SqlJsModule> | null = null
let sqlJsRuntime: SqlJsStatic | null = null

function importSqlJsModule(): Promise<SqlJsModule> {
  if (sqlJsModulePromise === null) {
    const attempt = import('sql.js').then((module) => module as unknown as SqlJsModule)
    sqlJsModulePromise = attempt
    void attempt.catch(() => {
      if (sqlJsModulePromise === attempt) sqlJsModulePromise = null
    })
  }
  return sqlJsModulePromise
}

export function loadSqlJs(config?: SqlJsConfig): Promise<SqlJsStatic> {
  if (sqlJsSingleton !== null) return sqlJsSingleton

  const attempt = importSqlJsModule().then((module) => module.default(config))

  sqlJsSingleton = attempt
  void attempt.then(
    (runtime) => {
      if (sqlJsSingleton === attempt) sqlJsRuntime = runtime
    },
    () => {
      if (sqlJsSingleton === attempt) sqlJsSingleton = null
    },
  )
  return attempt
}

export function disposeSqlJsRuntime(): void {
  sqlJsSingleton = null
  sqlJsRuntime = null
}

export class SQLiteDatabase {
  private readonly db: Database

  private constructor(db: Database) {
    this.db = db
  }

  static async create(
    config?: Parameters<typeof loadSqlJs>[0],
    snapshot?: Uint8Array,
  ): Promise<SQLiteDatabase> {
    const SQL = await loadSqlJs(config)
    sqlJsRuntime = SQL
    const raw = snapshot ? new SQL.Database(snapshot) : new SQL.Database()
    raw.run('PRAGMA foreign_keys = ON;')
    return new SQLiteDatabase(raw)
  }

  static createFromSnapshot(bytes: Uint8Array): SQLiteDatabase {
    if (sqlJsRuntime === null) {
      throw new Error('SQLite must be initialized before cloning a database snapshot.')
    }
    const raw = new sqlJsRuntime.Database(new Uint8Array(bytes))
    raw.run('PRAGMA foreign_keys = ON;')
    return new SQLiteDatabase(raw)
  }

  executeBatch(sql: string): StatementResult[] {
    const statements = splitStatements(sql)
    const results: StatementResult[] = []
    if (statements.length === 0) return results

    for (let index = 0; index < statements.length; index++) {
      if (isTransactionControlStatement(statements[index] as string)) {
        throw new SqlExecutionError(
          'Transaction-control statements are not supported in application-managed batches. Remove BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE, and END statements.',
          index,
          false,
        )
      }
    }

    const transactional = statements.length > 1
    let transactionStarted = false
    let index = 0
    try {
      if (transactional) {
        this.db.run('BEGIN TRANSACTION')
        transactionStarted = true
      }

      for (index = 0; index < statements.length; index++) {
        const statement = statements[index] as string
        const startedAt = performance.now()
        const stmt = this.db.prepare(statement)
        const columns = stmt.getColumnNames()
        const values: unknown[][] = []
        try {
          while (stmt.step()) {
            values.push(stmt.get() as unknown[])
          }
        } finally {
          stmt.free()
        }
        const executionTime = performance.now() - startedAt
        const type = classifyStatementType(statement)

        const rows = values.map((row) => {
          const record: Record<string, unknown> = {}
          columns.forEach((column, columnIndex) => {
            record[column] = row[columnIndex] ?? null
          })
          return record
        })

        results.push({
          statement,
          statementType: type,
          columns,
          rows,
          values,
          rowCount: values.length,
          rowsModified: isMutatingStatementType(type)
            ? this.db.getRowsModified()
            : null,
          hasResultSet: columns.length > 0,
          executionTime,
        })
      }

      if (transactional) {
        this.db.run('COMMIT')
        transactionStarted = false
      }
      return results
    } catch (error) {
      let rolledBack = false
      let rollbackError: string | undefined
      if (transactionStarted) {
        try {
          this.db.run('ROLLBACK')
          rolledBack = true
        } catch (rollbackFailure) {
          rollbackError = rollbackFailure instanceof Error
            ? rollbackFailure.message
            : String(rollbackFailure)
        }
      }
      const message = error instanceof Error ? error.message : String(error)
      const failureIndex = Math.min(index, statements.length - 1)
      throw new SqlExecutionError(message, failureIndex, rolledBack, rollbackError)
    }
  }

  runRaw(sql: string): void {
    this.db.run(sql)
  }

  queryAll(sql: string): { columns: string[]; values: unknown[][] } {
    const stmt = this.db.prepare(sql)
    try {
      const columns = stmt.getColumnNames()
      const values: unknown[][] = []
      while (stmt.step()) values.push(stmt.get() as unknown[])
      return { columns, values }
    } finally {
      stmt.free()
    }
  }

  queryOne(sql: string): { columns: string[]; row: unknown[] } | null {
    const { columns, values } = this.queryAll(sql)
    const row = values[0]
    return row ? { columns, row } : null
  }

  sqliteVersion(): string {
    const result = this.queryOne('SELECT sqlite_version() AS version')
    return String(result?.row[0] ?? 'unknown')
  }

  exportSnapshot(): Uint8Array {
    return this.db.export()
  }

  close(): void {
    this.db.close()
  }
}

export function hasExecutableSql(sql: string): boolean {
  return splitStatements(sql).some(hasExecutableContent)
}
