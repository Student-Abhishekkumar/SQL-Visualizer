import { describe, expect, it, vi } from 'vitest'
import type { StatementResult } from '../../types/query'
import { SqlExecutionError, type SQLiteDatabase } from '../../services/database/sqliteService'
import {
  executeQuery,
  type QueryExecutionEnvironment,
} from './executeQuery'

function statement(overrides: Partial<StatementResult> = {}): StatementResult {
  return {
    statement: 'SELECT 1',
    statementType: 'SELECT',
    columns: ['value'],
    rows: [{ value: 1 }],
    values: [[1]],
    rowCount: 1,
    rowsModified: null,
    hasResultSet: true,
    executionTime: 0.1,
    ...overrides,
  }
}

function fakeDb(executeBatch: () => StatementResult[]): SQLiteDatabase {
  return { executeBatch } as unknown as SQLiteDatabase
}

function environment(
  db: SQLiteDatabase | null,
  overrides: Partial<QueryExecutionEnvironment> = {},
): QueryExecutionEnvironment {
  return {
    getLiveDatabase: () => db,
    getActiveDatabaseId: () => 'db-1',
    persistActiveDatabase: async () => true,
    onStart: () => {},
    isLive: () => true,
    refreshWorkspace: () => {},
    ...overrides,
  }
}

describe('executeQuery', () => {
  it('rejects empty input without starting execution', async () => {
    const getLiveDatabase = vi.fn(() => null)
    const onStart = vi.fn()
    const outcome = await executeQuery(
      '  -- only a comment\n',
      environment(null, { getLiveDatabase, onStart }),
    )

    expect(outcome.result.success).toBe(false)
    expect(outcome.result.error).toMatch(/No SQL statement/i)
    expect(outcome.publish).toBe(true)
    expect(outcome.finish).toBe(false)
    expect(getLiveDatabase).not.toHaveBeenCalled()
    expect(onStart).not.toHaveBeenCalled()
  })

  it('rejects execution when no database is open', async () => {
    const onStart = vi.fn()
    const outcome = await executeQuery('SELECT 1', environment(null, { onStart }))

    expect(outcome.result.success).toBe(false)
    expect(outcome.result.error).toMatch(/No database is open/i)
    expect(outcome.publish).toBe(true)
    expect(outcome.finish).toBe(false)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('executes a read-only query without persisting or refreshing', async () => {
    const db = fakeDb(() => [statement()])
    const persist = vi.fn(async () => true)
    const refresh = vi.fn()
    const onStart = vi.fn()
    const outcome = await executeQuery(
      'SELECT 1',
      environment(db, { persistActiveDatabase: persist, refreshWorkspace: refresh, onStart }),
    )

    expect(outcome.result.success).toBe(true)
    expect(outcome.result.committed).toBe(true)
    expect(outcome.result.rows).toEqual([{ value: 1 }])
    expect(outcome.result.databaseId).toBe('db-1')
    expect(outcome.publish).toBe(true)
    expect(outcome.finish).toBe(true)
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(persist).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('persists and refreshes after a mutating batch', async () => {
    const db = fakeDb(() => [
      statement({ statement: 'CREATE TABLE t (id INTEGER)', statementType: 'CREATE', columns: [], rows: [], values: [], rowCount: 0, hasResultSet: false, rowsModified: 0 }),
      statement({ statement: 'INSERT INTO t VALUES (1)', statementType: 'INSERT', columns: [], rows: [], values: [], rowCount: 0, hasResultSet: false, rowsModified: 1 }),
    ])
    const persist = vi.fn(async () => true)
    const refresh = vi.fn()
    const outcome = await executeQuery(
      'CREATE TABLE t (id INTEGER); INSERT INTO t VALUES (1)',
      environment(db, { persistActiveDatabase: persist, refreshWorkspace: refresh }),
    )

    expect(outcome.result.success).toBe(true)
    expect(persist).toHaveBeenCalledWith(db)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(outcome.publish).toBe(true)
  })

  it('reports a post-commit persistence failure honestly', async () => {
    const db = fakeDb(() => [
      statement({ statement: 'INSERT INTO t VALUES (1)', statementType: 'INSERT', columns: [], rows: [], values: [], rowCount: 0, hasResultSet: false, rowsModified: 1 }),
    ])
    const outcome = await executeQuery(
      'INSERT INTO t VALUES (1)',
      environment(db, { persistActiveDatabase: async () => false }),
    )

    expect(outcome.result.success).toBe(false)
    expect(outcome.result.committed).toBe(true)
    expect(outcome.result.rolledBack).toBe(false)
    expect(outcome.result.persistencePending).toBe(true)
    expect(outcome.result.error).toMatch(/committed.*persistence failed/i)
    expect(outcome.publish).toBe(true)
    expect(outcome.finish).toBe(true)
  })

  it('does not publish or refresh a result after the database went stale', async () => {
    const db = fakeDb(() => [
      statement({ statement: 'INSERT INTO t VALUES (1)', statementType: 'INSERT', columns: [], rows: [], values: [], rowCount: 0, hasResultSet: false, rowsModified: 1 }),
    ])
    const refresh = vi.fn()
    const outcome = await executeQuery(
      'INSERT INTO t VALUES (1)',
      environment(db, { isLive: () => false, refreshWorkspace: refresh }),
    )

    expect(outcome.publish).toBe(false)
    expect(outcome.finish).toBe(true)
    expect(refresh).not.toHaveBeenCalled()
  })

  it('surfaces rollback metadata from a SQLite execution error', async () => {
    const db = fakeDb(() => {
      throw new SqlExecutionError('UNIQUE constraint failed', 1, true)
    })
    const outcome = await executeQuery('INSERT INTO t VALUES (1)', environment(db))

    expect(outcome.result.success).toBe(false)
    expect(outcome.result.rolledBack).toBe(true)
    expect(outcome.result.errorStatementIndex).toBe(1)
    expect(outcome.result.error).toMatch(/rolled back/i)
    expect(outcome.publish).toBe(true)
    expect(outcome.finish).toBe(true)
  })

  it('surfaces a generic execution error without claiming a rollback', async () => {
    const db = fakeDb(() => {
      throw new Error('unexpected failure')
    })
    const outcome = await executeQuery('SELECT 1', environment(db))

    expect(outcome.result.success).toBe(false)
    expect(outcome.result.rolledBack).toBe(false)
    expect(outcome.result.error).toBe('unexpected failure')
    expect(outcome.finish).toBe(true)
  })
})
