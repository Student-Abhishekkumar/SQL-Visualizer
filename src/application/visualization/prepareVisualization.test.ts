import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SQLiteDatabase } from '../../services/database/sqliteService'
import { prepareVisualization } from './prepareVisualization'

let db: SQLiteDatabase

beforeEach(async () => {
  db = await SQLiteDatabase.create()
  db.runRaw(`
    CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT);
    INSERT INTO items (id, label) VALUES (1, 'one'), (2, 'two');
  `)
})

afterEach(() => {
  db.close()
})

const ports = () => ({
  getLiveDatabase: () => db,
  getActiveDatabaseId: () => 'db-1',
})

describe('prepareVisualization', () => {
  it('prepares a supported SELECT trace with parity validation', () => {
    const prepared = prepareVisualization('SELECT id FROM items ORDER BY id', ['SELECT id FROM items ORDER BY id'], ports())

    expect(prepared.status).toBe('ready')
    expect(prepared.trace).not.toBeNull()
    expect(prepared.trace?.events.length).toBeGreaterThan(0)
    expect(prepared.validation?.validated).toBe(true)
    expect(prepared.actualRowCount).toBe(2)
    expect(prepared.databaseId).toBe('db-1')
  })

  it('reports unsupported queries without executing them', () => {
    const prepared = prepareVisualization('SELECT ABS(id) FROM items', ['SELECT ABS(id) FROM items'], ports())

    expect(prepared.status).toBe('unsupported')
    expect(prepared.trace).toBeNull()
    expect(prepared.validation).toBeNull()
    expect(prepared.unavailableReasons.length).toBeGreaterThan(0)
  })

  it('reports an unavailable database before any simulation', () => {
    const prepared = prepareVisualization('SELECT 1', ['SELECT 1'], {
      getLiveDatabase: () => null,
      getActiveDatabaseId: () => null,
    })

    expect(prepared.status).toBe('unavailable')
    expect(prepared.unavailableReasons[0]).toMatch(/database is not ready/i)
    expect(prepared.databaseId).toBeNull()
  })
})
