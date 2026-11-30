import type { ValidationResult, VisualizedRow } from '../../types/visualization'
import { rowKey, rowsEqual, rowsMatchUnordered } from './rowIdentity'

function normalizeLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, '')
}

export interface ComparableSimulationResult {
  finalColumns: string[]
  finalRows: VisualizedRow[]
  hasDeterministicOrder: boolean
}

export function compareSimulationWithSqlite(
  trace: ComparableSimulationResult,
  actual: { columns: string[]; values: unknown[][] },
): ValidationResult {
  const method: ValidationResult['method'] = trace.hasDeterministicOrder ? 'ordered' : 'unordered'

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
