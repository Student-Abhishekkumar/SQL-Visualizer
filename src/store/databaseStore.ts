import { create } from 'zustand'
import type {
  DatabaseInfo,
  DatabaseSchema,
  DatabaseStatus,
} from '../types/database'
import type { QueryExecutionResult } from '../types/query'
import { executeQuery } from '../application/sql/executeQuery'
import {
  createDatabase as createManagedDatabase,
  deleteDatabase as deleteManagedDatabase,
  duplicateDatabase as duplicateManagedDatabase,
  exportDatabase as exportManagedDatabase,
  exportDatabaseSql as exportManagedDatabaseSql,
  getActiveDatabase,
  getActiveDatabaseId,
  getDatabases,
  getLiveDatabase,
  importDatabase as importManagedDatabase,
  initDatabaseManager,
  openDatabase as openManagedDatabase,
  persistActiveDatabase,
  renameDatabase as renameManagedDatabase,
  resetDatabase as resetManagedDatabase,
  type CreateDatabaseInput,
  type ImportDatabaseInput,
  type SqlJsConfig,
} from '../services/database/databaseManager'
import { getDatabaseSchema } from '../services/database/schemaService'
import { resetVisualizationForDatabaseSwitch } from './visualizationReset'

/**
 * Database application state: workspace lifecycle, the active live
 * schema, cached metadata for every database and the last result.
 * Every execution resolves the live connection and database id at call
 * time so a stale reference can never target the wrong database.
 */

interface DatabaseState {
  status: DatabaseStatus
  /** Populated when status === 'error'. */
  initError: string | null
  schema: DatabaseSchema | null
  /** Id of the database queries run against, or null when none is open. */
  activeDatabaseId: string | null
  /** Metadata for every known database, most recently used first. */
  databases: DatabaseInfo[]
  isExecuting: boolean
  lastResult: QueryExecutionResult | null

  initialize: (config?: SqlJsConfig) => Promise<void>
  execute: (sql: string) => Promise<QueryExecutionResult>
  refreshSchema: () => void

  openDatabase: (id: string) => Promise<void>
  createDatabase: (input: CreateDatabaseInput) => Promise<DatabaseInfo>
  importDatabase: (input: ImportDatabaseInput) => Promise<DatabaseInfo>
  renameDatabase: (id: string, name: string) => Promise<DatabaseInfo>
  duplicateDatabase: (id: string, name?: string) => Promise<DatabaseInfo>
  deleteDatabase: (id: string) => Promise<void>
  resetDatabase: (id?: string, config?: SqlJsConfig) => Promise<DatabaseSchema>
  exportDatabase: (id?: string) => Promise<Uint8Array>
  exportDatabaseSql: (id?: string) => Promise<{ sql: string; fileName: string }>
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/** Apply a database switch: refresh metadata, drop stale results/traces. */
function applyActiveDatabase(
  set: (partial: Partial<DatabaseState>) => void,
  schema: DatabaseSchema | null,
  activeDatabaseId: string | null,
): void {
  set({
    status: 'ready',
    initError: null,
    schema,
    activeDatabaseId,
    databases: [...getDatabases()],
    lastResult: null,
  })
  // A trace/results from the previous database must never be shown.
  resetVisualizationForDatabaseSwitch()
}

export const useDatabaseStore = create<DatabaseState>()((set, get) => ({
  status: 'uninitialized',
  initError: null,
  schema: null,
  activeDatabaseId: null,
  databases: [],
  isExecuting: false,
  lastResult: null,

  initialize: async (config) => {
    if (get().status === 'initializing') return
    set({ status: 'initializing', initError: null })
    try {
      const result = await initDatabaseManager(config)
      set({
        status: 'ready',
        schema: result.schema,
        activeDatabaseId: result.activeDatabaseId,
        databases: result.databases,
        initError: null,
      })
      resetVisualizationForDatabaseSwitch()
    } catch (error) {
      set({
        status: 'error',
        initError: messageOf(error, 'Failed to initialize database'),
      })
    }
  },

  execute: async (sql) => {
    const outcome = await executeQuery(sql, {
      getLiveDatabase,
      getActiveDatabaseId,
      persistActiveDatabase,
      onStart: () => set({ isExecuting: true }),
      isLive: (db) => getLiveDatabase() === db,
      refreshWorkspace: () => {
        get().refreshSchema()
        set({ databases: [...getDatabases()] })
      },
    })

    if (!outcome.finish) {
      if (outcome.publish) set({ lastResult: outcome.result })
    } else if (outcome.publish) {
      set({ isExecuting: false, lastResult: outcome.result })
    } else {
      set({ isExecuting: false })
    }
    return outcome.result
  },

  refreshSchema: () => {
    const db = getLiveDatabase()
    if (!db) {
      set({ schema: null })
      return
    }
    const info = getActiveDatabase()
    set({ schema: getDatabaseSchema(db, info?.name ?? 'Database') })
  },

  openDatabase: async (id) => {
    const schema = await openManagedDatabase(id)
    applyActiveDatabase(set, schema, id)
  },

  createDatabase: async (input) => {
    const { info, schema } = await createManagedDatabase(input)
    applyActiveDatabase(set, schema, info.id)
    return info
  },

  importDatabase: async (input) => {
    const { info, schema } = await importManagedDatabase(input)
    applyActiveDatabase(set, schema, info.id)
    return info
  },

  renameDatabase: async (id, name) => {
    const info = await renameManagedDatabase(id, name)
    set({ databases: [...getDatabases()] })
    if (get().activeDatabaseId === id) {
      get().refreshSchema()
    }
    return info
  },

  duplicateDatabase: async (id, name) => {
    const info = await duplicateManagedDatabase(id, name)
    set({ databases: [...getDatabases()] })
    return info
  },

  deleteDatabase: async (id) => {
    const result = await deleteManagedDatabase(id)
    applyActiveDatabase(set, result.schema, result.activeDatabaseId)
  },

  resetDatabase: async (id, config) => {
    const targetId = id ?? getActiveDatabaseId()
    const schema = await resetManagedDatabase(id, config)
    const activeId = getActiveDatabaseId()
    const isActive = targetId === activeId
    set({
      ...(isActive ? { schema, lastResult: null } : {}),
      activeDatabaseId: activeId,
      databases: [...getDatabases()],
    })
    // Resetting another database must not clear the active canvas/results.
    if (isActive) resetVisualizationForDatabaseSwitch()
    return schema
  },

  exportDatabase: async (id) => exportManagedDatabase(id),

  exportDatabaseSql: async (id) => exportManagedDatabaseSql(id),
}))
