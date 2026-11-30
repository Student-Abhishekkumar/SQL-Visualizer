import type { SQLiteDatabase } from '../database/sqliteService'
import { detectStatementType, parseSql } from '../sql/sqlParser'
import type {
  NestedBlockValidation,
  NestedQueryTrace,
  ValidationResult,
  VisualizationTrace,
} from '../../types/visualization'
import { interpretQuery } from './astInterpreter'
import { compareSimulationWithSqlite } from './parity'
import { simulateQuery, type SimulationOptions, type SimulationOutcome, type TableData } from './simulator'
import { previewDml } from './dmlSimulator'
import { previewDdl } from './ddlSimulator'
import {
  deriveAffinity,
  normalizeCollation,
  type ColumnMeta,
} from './sqliteAffinity'

export { compareSimulationWithSqlite } from './parity'
export type { ComparableSimulationResult } from './parity'

interface RawColumnDefinition {
  column?: { column?: unknown } | string
  collate?: { collate?: { name?: unknown }; name?: unknown } | null
}

function declaredCollations(ast: unknown): Map<string, string> {
  const collations = new Map<string, string>()
  if (ast === null || typeof ast !== 'object') return collations
  const definitions = (ast as { create_definitions?: unknown }).create_definitions
  if (!Array.isArray(definitions)) return collations
  for (const definition of definitions as RawColumnDefinition[]) {
    const rawName = typeof definition.column === 'string'
      ? definition.column
      : definition.column?.column
    const name = typeof rawName === 'string' ? rawName : null
    const rawCollation = definition.collate?.collate?.name ?? definition.collate?.name
    if (name !== null && typeof rawCollation === 'string' && rawCollation !== '') {
      collations.set(name.toLowerCase(), rawCollation)
    }
  }
  return collations
}

export function readTableFromDb(db: SQLiteDatabase, name: string): TableData | null {
  try {
    const quotedName = `"${name.replace(/"/g, '""')}"`
    const result = db.queryAll(`SELECT * FROM ${quotedName}`)
    const tableInfo = db.queryAll(`PRAGMA table_info(${quotedName})`)
    const createSql = db.queryOne(
      `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${name.replace(/'/g, "''")}'`,
    )?.row[0]
    const collations = declaredCollations(typeof createSql === 'string' ? parseSql(createSql) : null)
    const infoByName = new Map(
      tableInfo.values.map((row) => [String(row[1] ?? '').toLowerCase(), row] as const),
    )
    const columnMeta: Array<ColumnMeta | null> = result.columns.map((column) => {
      const info = infoByName.get(column.toLowerCase())
      if (info === undefined) return null
      const affinity = deriveAffinity(String(info[2] ?? ''))
      const declared = collations.get(column.toLowerCase())
      if (declared === undefined) return { affinity, collation: 'BINARY' }
      const collation = normalizeCollation(declared)
      return collation === null
        ? { affinity, collation: 'BINARY', unsupportedCollation: declared }
        : { affinity, collation }
    })
    return {
      columns: [...result.columns],
      rows: result.values.map((row) => [...row]),
      columnMeta,
    }
  } catch {
    return null
  }
}

function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

function blockValidationSql(block: NestedQueryTrace, trace: VisualizationTrace): string | null {
  const blocks = trace.nestedQueries ?? []
  const byId = new Map(blocks.map((candidate) => [candidate.id, candidate]))
  const needed = new Set<string>()
  const visit = (blockId: string): void => {
    if (needed.has(blockId)) return
    const dependency = byId.get(blockId)
    if (dependency === undefined) return
    needed.add(blockId)
    for (const transitive of dependency.dependencies ?? []) visit(transitive.blockId)
  }
  for (const dependency of block.dependencies ?? []) visit(dependency.blockId)

  const definitions: string[] = []
  for (const candidate of blocks) {
    if (candidate.kind !== 'cte' || !needed.has(candidate.id)) continue
    const definition = cteDefinitionSql(candidate)
    if (definition === null) return null
    definitions.push(definition)
  }

  if (block.kind === 'cte') {
    if (block.cteName === undefined || block.cteName === '') return null
    const target = cteDefinitionSql(block)
    if (target === null) return null
    definitions.push(target)
    return `WITH ${definitions.join(', ')} SELECT * FROM ${quoteIdentifier(block.cteName)}`
  }

  if (block.sql.trim() === '') return null
  if (definitions.length === 0) return block.sql
  return `WITH ${definitions.join(', ')} ${block.sql}`
}

function cteDefinitionSql(block: NestedQueryTrace): string | null {
  if (block.cteName === undefined || block.cteName === '' || block.sql.trim() === '') return null
  const columnList =
    block.cteColumns !== null && block.cteColumns !== undefined
      ? `(${block.cteColumns.map(quoteIdentifier).join(', ')})`
      : ''
  return `${quoteIdentifier(block.cteName)}${columnList} AS (${block.sql})`
}

export function validateNestedBlocks(
  trace: VisualizationTrace,
  db: SQLiteDatabase,
): NestedBlockValidation[] {
  const results: NestedBlockValidation[] = []
  for (const block of trace.nestedQueries ?? []) {
    const method: NestedBlockValidation['method'] = block.hasDeterministicOrder
      ? 'ordered'
      : 'unordered'
    if (block.status === 'unsupported') {
      results.push({
        blockId: block.id,
        label: block.label,
        validated: false,
        method,
        skipped: true,
        detail:
          block.unavailableReasons?.[0] ?? 'This nested block could not be simulated.',
      })
      continue
    }
    if (block.truncated === true) {
      results.push({
        blockId: block.id,
        label: block.label,
        validated: false,
        method,
        skipped: true,
        incomplete: block.incomplete === true,
        detail:
          'The nested block was capped for display, so its parity with SQLite cannot be claimed.',
      })
      continue
    }
    if (block.incomplete === true) {
      const reasons = block.incompleteReasons ?? []
      results.push({
        blockId: block.id,
        label: block.label,
        validated: false,
        method,
        skipped: true,
        incomplete: true,
        detail: `This block read an incomplete intermediate result${
          reasons.length > 0 ? ` (${reasons.join('; ')})` : ''
        }, so its parity with SQLite cannot be claimed.`,
      })
      continue
    }
    if (block.sql.trim() === '') {
      results.push({
        blockId: block.id,
        label: block.label,
        validated: false,
        method,
        skipped: true,
        detail: 'The nested block has no executable SQL text.',
      })
      continue
    }
    const validationSql = blockValidationSql(block, trace)
    if (validationSql === null) {
      results.push({
        blockId: block.id,
        label: block.label,
        validated: false,
        method,
        skipped: true,
        detail:
          'This block cannot be validated independently because a prerequisite CTE definition is unavailable.',
      })
      continue
    }
    let actual: { columns: string[]; values: unknown[][] }
    try {
      const result = db.queryAll(validationSql)
      actual = { columns: [...result.columns], values: result.values.map((row) => [...row]) }
    } catch (error) {
      results.push({
        blockId: block.id,
        label: block.label,
        validated: false,
        method,
        skipped: true,
        detail: `SQLite could not execute this block in isolation: ${String(error)}`,
      })
      continue
    }
    const comparison = compareSimulationWithSqlite(
      {
        finalColumns: block.finalColumns,
        finalRows: block.finalRows,
        hasDeterministicOrder: block.hasDeterministicOrder === true,
      },
      actual,
    )
    results.push({
      blockId: block.id,
      label: block.label,
      validated: comparison.validated,
      method: comparison.method,
      detail: comparison.detail,
    })
  }
  return results
}

export interface SimulateAndValidateOutcome {
  simulation: SimulationOutcome
  execution: { columns: string[]; values: unknown[][] } | null
  validation: ValidationResult | null
}

export function simulateAndValidate(
  sql: string,
  statements: string[],
  db: SQLiteDatabase,
  options: SimulationOptions = {},
): SimulateAndValidateOutcome {
  const statementType = detectStatementType(statements[0] ?? sql)
  if (statementType === 'INSERT' || statementType === 'UPDATE' || statementType === 'DELETE') {
    return previewDml(sql, statements, db, options)
  }
  if (statementType === 'CREATE' || statementType === 'ALTER' || statementType === 'DROP') {
    return previewDdl(sql, statements, db)
  }

  const simulation = (() => {
    const interpretation = interpretQuery(sql, statements)
    if (interpretation.structure === null || interpretation.unsupportedReasons.length > 0) {
      return { ok: false as const, reasons: interpretation.unsupportedReasons.length > 0 ? interpretation.unsupportedReasons : ['The query could not be interpreted.'] }
    }
    return simulateQuery(sql, interpretation.structure, (name) => readTableFromDb(db, name), options)
  })()

  let execution: { columns: string[]; values: unknown[][] } | null = null
  let validation: ValidationResult | null = null

  if (simulation.ok) {
    try {
      const batch = db.executeBatch(statements.length === 1 ? statements[0] ?? sql : sql)
      const primary = batch.find((result) => result.hasResultSet)
      if (primary !== undefined) {
        execution = { columns: primary.columns, values: primary.values.map((row) => [...row]) }
      }
    } catch {
      execution = null
    }
  }

  if (simulation.ok && execution !== null) {
    validation = compareSimulationWithSqlite(simulation.trace, execution)
    if ((simulation.trace.nestedQueries?.length ?? 0) > 0) {
      validation = { ...validation, nested: validateNestedBlocks(simulation.trace, db) }
    }
    if (simulation.trace.incomplete === true) {
      const reasons = simulation.trace.incompleteReasons ?? []
      const note = `The visualization is incomplete${
        reasons.length > 0 ? ` (${reasons.join('; ')})` : ''
      }, so the displayed rows are not the complete relation.`
      validation = {
        ...validation,
        validated: false,
        incomplete: true,
        incompleteReasons: reasons,
        detail:
          validation.detail === undefined || validation.detail === ''
            ? `${note} Parity with SQLite cannot be claimed.`
            : `${validation.detail} ${note}`,
      }
    }
  }

  return { simulation, execution, validation }
}
