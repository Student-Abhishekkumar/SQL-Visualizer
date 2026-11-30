import type { Expression, QueryStructure } from './astInterpreter'
import type { TableData } from './tableData'

export interface CorrelationFinding {
  correlated: boolean
  reference?: string
  schemaResolved?: boolean
}

interface ColumnReference {
  table: string | null
  name: string
}

function collectReferences(expr: Expression | null, out: ColumnReference[]): void {
  if (expr === null) return
  switch (expr.kind) {
    case 'column':
      out.push({ table: expr.table, name: expr.name })
      break
    case 'comparison':
    case 'logical':
    case 'arithmetic':
      collectReferences(expr.left, out)
      collectReferences(expr.right, out)
      break
    case 'not':
    case 'unary_minus':
      collectReferences(expr.operand, out)
      break
    case 'collate':
      collectReferences(expr.operand, out)
      break
    case 'aggregate':
      collectReferences(expr.call.argument, out)
      break
    case 'list':
      for (const item of expr.exprs) collectReferences(item, out)
      break
    case 'subquery':
      break
    case 'in_subquery':
      collectReferences(expr.left, out)
      break
    case 'exists_subquery':
      break
    default:
      break
  }
}

function referencesOf(structure: QueryStructure): ColumnReference[] {
  const references: ColumnReference[] = []
  for (const item of structure.selectItems) collectReferences(item.expression, references)
  collectReferences(structure.where, references)
  for (const expr of structure.groupBy) collectReferences(expr, references)
  collectReferences(structure.having, references)
  for (const term of structure.orderBy) collectReferences(term.expression, references)
  for (const join of structure.joins) collectReferences(join.on, references)
  return references
}

function tableRefsOf(structure: QueryStructure): Array<{ name: string; alias: string | null }> {
  return [structure.from, ...structure.joins.map((join) => join.table)]
}

function columnsOf(
  structure: QueryStructure,
  getTableData: (name: string) => TableData | null,
): Set<string> {
  const columns = new Set<string>()
  for (const table of tableRefsOf(structure)) {
    const data = getTableData(table.name)
    if (data === null) continue
    for (const column of data.columns) columns.add(column.toLowerCase())
  }
  return columns
}

function qualifiersOf(structure: QueryStructure): Set<string> {
  const qualifiers = new Set<string>()
  for (const table of tableRefsOf(structure)) {
    qualifiers.add(table.name.toLowerCase())
    if (table.alias !== null) qualifiers.add(table.alias.toLowerCase())
  }
  return qualifiers
}

export function detectCorrelation(
  inner: QueryStructure,
  ancestors: QueryStructure[],
  getTableData: (name: string) => TableData | null,
): CorrelationFinding {
  const innerQualifiers = qualifiersOf(inner)
  const innerColumns = columnsOf(inner, getTableData)
  const references = referencesOf(inner)

  for (const reference of references) {
    if (reference.table === null) continue
    if (!innerQualifiers.has(reference.table.toLowerCase())) {
      return {
        correlated: true,
        reference: `${reference.table}.${reference.name}`,
        schemaResolved: false,
      }
    }
  }

  const ancestorColumns = ancestors.map((ancestor) => columnsOf(ancestor, getTableData))
  for (const reference of references) {
    if (reference.table !== null) continue
    const name = reference.name.toLowerCase()
    if (innerColumns.has(name)) continue
    for (let index = ancestorColumns.length - 1; index >= 0; index--) {
      if (ancestorColumns[index]?.has(name)) {
        return { correlated: true, reference: reference.name, schemaResolved: true }
      }
    }
  }

  return { correlated: false }
}
