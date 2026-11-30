import type { DatabaseSchema } from '../../types/database'
import {
  closeLiveDatabase,
  getLiveDatabase,
  getActiveDatabase,
  initDatabaseManager,
  openDatabase,
  persistActiveDatabase,
  resetDatabase as resetManagedDatabase,
  type SqlJsConfig,
} from './databaseManager'

export type { SqlJsConfig }

export { getLiveDatabase }

export interface InitializeResult {
  db: NonNullable<ReturnType<typeof getLiveDatabase>>
  restored: boolean
  schema: DatabaseSchema
}

export async function initializeDatabase(
  config?: SqlJsConfig,
): Promise<InitializeResult> {
  const result = await initDatabaseManager(config)
  const db = getLiveDatabase()
  if (db === null || result.schema === null) {
    throw new Error('No database could be initialized.')
  }
  return { db, restored: result.restored, schema: result.schema }
}

export async function resetDatabase(config?: SqlJsConfig): Promise<DatabaseSchema> {
  return resetManagedDatabase(undefined, config)
}

export async function persistDatabase(
  db: NonNullable<ReturnType<typeof getLiveDatabase>>,
): Promise<boolean> {
  return persistActiveDatabase(db)
}

export function closeDatabase(): void {
  closeLiveDatabase()
}

export { openDatabase, getActiveDatabase }
