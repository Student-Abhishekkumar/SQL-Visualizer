import type { ValidationResult, VisualizationTrace } from '../../types/visualization'
import type { SQLiteDatabase } from '../../services/database/sqliteService'
import { simulateAndValidate } from '../../services/visualization/validation'

/**
 * Application use case: prepare a visualization for playback.
 *
 * Interprets and simulates the query, executes it for real in SQLite
 * only after simulation succeeds, validates parity, and packages the
 * result for the store. Playback is deliberately not part of this step:
 * the returned trace is immutable, and the store only chooses which
 * events are visible.
 */

export interface VisualizationPreparationPorts {
  getLiveDatabase: () => SQLiteDatabase | null
  getActiveDatabaseId: () => string | null
}

export interface PreparedVisualization {
  status: 'ready' | 'unsupported' | 'unavailable'
  unavailableReasons: string[]
  trace: VisualizationTrace | null
  validation: ValidationResult | null
  actualRowCount: number | null
  databaseId: string | null
}

export function prepareVisualization(
  sql: string,
  statements: string[],
  ports: VisualizationPreparationPorts,
): PreparedVisualization {
  const db = ports.getLiveDatabase()
  const databaseId = ports.getActiveDatabaseId()
  if (db === null) {
    return {
      status: 'unavailable',
      unavailableReasons: ['The database is not ready yet. Run a query first, then visualize.'],
      trace: null,
      validation: null,
      actualRowCount: null,
      databaseId,
    }
  }

  const outcome = simulateAndValidate(sql, statements, db)
  if (!outcome.simulation.ok) {
    return {
      status: 'unsupported',
      unavailableReasons: outcome.simulation.reasons,
      trace: null,
      validation: null,
      actualRowCount: outcome.execution?.values.length ?? null,
      databaseId,
    }
  }

  const trace = outcome.simulation.trace
  return {
    status: 'ready',
    unavailableReasons: [],
    trace,
    validation: outcome.validation,
    actualRowCount:
      trace.dml?.affectedRowCount ??
      (trace.ddl !== undefined ? 0 : outcome.execution?.values.length ?? null),
    databaseId,
  }
}
