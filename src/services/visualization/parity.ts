/**
 * SQLite parity comparison.
 *
 * Kept separate from the validation pipeline so both the SELECT
 * simulation and the isolated DML preview can compare results without
 * importing each other through `validation.ts`.
 *
 * Comparison strategy:
 * - `ordered` only when the trace reports a fully determined order
 *   (ORDER BY without ties). Otherwise SQLite does not guarantee row
 *   order, and comparison is `unordered` (multiset equality).
 * - Column labels are compared leniently (case/whitespace-insensitive)
 *   because SQLite reproduces the source spelling of expressions.
 * - Numbers compare with a small relative tolerance (both sides are
 *   IEEE doubles; SUM/AVG must agree), NULLs compare as equal.
 */

import type { ValidationResult, VisualizedRow } from '../../types/visualization'
import { rowKey, rowsEqual, rowsMatchUnordered } from './rowIdentity'

function normalizeLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, '')
}

/** Minimal result shape the comparator needs from a trace. */
export interface ComparableSimulationResult {
  finalColumns: string[]
  finalRows: VisualizedRow[]
  /** True when ORDER BY fully determines the row order (no ties). */
  hasDeterministicOrder: boolean
}

/**
 * Compare the simulation trace's final result against SQLite's real
 * result. `actual.values` holds positional row values.
 */
export function compareSimulationWithSqlite(
  trace: ComparableSimulationResult,
  actual: { columns: string[]; values: unknown[][] },
): ValidationResult {
  const method: ValidationResult['method'] = trace.hasDeterministicOrder ? 'ordered' : 'unordered'

  // --- columns -------------------------------------------------------------
  if (trace.finalColumns.length !== actual.columns.length) {
    return {
      validated: false,
      method,
      detail: `Column count differs: simulation produced ${trace.finalColumns.length} columns (${trace.finalColumns.join(', ')}), SQLite produced ${actual.columns.length} (${actual.columns.join(', ')}).`,
      actualColumns: actual.columns,
      actualRowCount: actual.values.length,
    }
  }
  for (let i = 0; i < trace.finalColumns.length; i++) {
    const simulated = normalizeLabel(trace.finalColumns[i] ?? '')
    const real = normalizeLabel(actual.columns[i] ?? '')
    if (simulated !== real) {
      return {
        validated: false,
        method,
        detail: `Column name differs at position ${i + 1}: simulation "${trace.finalColumns[i]}", SQLite "${actual.columns[i]}".`,
        actualColumns: actual.columns,
        actualRowCount: actual.values.length,
      }
    }
  }

  // --- rows ------------------------------------------------------------------
  const simulatedRows = trace.finalRows.map((row) => row.values)
  if (simulatedRows.length !== actual.values.length) {
    return {
      validated: false,
      method,
      detail: `Row count differs: simulation produced ${simulatedRows.length}, SQLite produced ${actual.values.length}.`,
      actualColumns: actual.columns,
      actualRowCount: actual.values.length,
    }
  }

  if (method === 'ordered') {
    for (let i = 0; i < simulatedRows.length; i++) {
      const simulated = simulatedRows[i] ?? []
      const real = actual.values[i] ?? []
      if (!rowsEqual(simulated, real)) {
        return {
          validated: false,
          method,
          detail: `Row ${i + 1} differs: simulation [${rowKey(simulated)}], SQLite [${rowKey(real)}].`,
          actualColumns: actual.columns,
          actualRowCount: actual.values.length,
        }
      }
    }
  } else {
    // Multiset comparison uses the same type-aware comparator as ordered
    // validation, including the documented floating-point tolerance.
    if (!rowsMatchUnordered(simulatedRows, actual.values)) {
      return {
        validated: false,
        method,
        detail: 'Row multiset differs: simulation and SQLite produced different rows.',
        actualColumns: actual.columns,
        actualRowCount: actual.values.length,
      }
    }
  }

  return {
    validated: true,
    method,
    actualColumns: actual.columns,
    actualRowCount: actual.values.length,
  }
}
