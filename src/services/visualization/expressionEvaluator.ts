import type {
  AggregateCall,
  ComparisonExpr,
  Expression,
  ListExpr,
} from './astInterpreter'
import { rowKey } from './rowIdentity'
import {
  applyNumericAffinity,
  applyTextAffinity,
  compareValues,
  normalizeKeyValue,
  type CollationName,
  type ColumnMeta,
} from './sqliteAffinity'

export type EvalVerdict = 'true' | 'false' | 'unknown'

export class EvaluationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EvaluationError'
  }
}

export interface RowContext {
  columns: string[]
  values: unknown[]
  aggregates?: Record<string, unknown>
  subqueryValues?: ReadonlyMap<string, unknown>
  columnMeta?: ReadonlyArray<ColumnMeta | null | undefined>
  subqueryColumnMeta?: ReadonlyMap<string, ColumnMeta>
}

const NUMERIC_PREFIX = /^[ \t\n]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/

export function toSqliteNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isNaN(value) ? 0 : value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string') {
    const match = NUMERIC_PREFIX.exec(value)
    if (match === null) return 0
    return Number.parseFloat(match[0] as string)
  }
  return 0
}

function isIntegerValue(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value)
}

export function compareNonNull(a: unknown, b: unknown): number {
  return compareValues(a, b, 'BINARY')
}

export function likeToRegex(pattern: string): RegExp {
  let body = ''
  for (const ch of pattern) {
    if (ch === '%') body += '[\\s\\S]*'
    else if (ch === '_') body += '[\\s\\S]'
    else body += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${body}$`, 'i')
}

function splitLabel(label: string): { table: string | null; name: string } {
  const dot = label.indexOf('.')
  if (dot >= 0) {
    return { table: label.slice(0, dot), name: label.slice(dot + 1) }
  }
  return { table: null, name: label }
}

function resolveColumnIndex(
  table: string | null,
  name: string,
  text: string,
  ctx: RowContext,
): number {
  const wantedName = name.toLowerCase()
  const wantedTable = table === null ? null : table.toLowerCase()
  let matchIndex = -1
  let ambiguous = false
  for (let i = 0; i < ctx.columns.length; i++) {
    const label = ctx.columns[i] ?? ''
    const { table: labelTable, name: labelName } = splitLabel(label)
    if (labelName.toLowerCase() !== wantedName) continue
    if (wantedTable !== null && (labelTable ?? '').toLowerCase() !== wantedTable) continue
    if (matchIndex === -1) matchIndex = i
    else ambiguous = true
  }
  if (matchIndex === -1) {
    throw new EvaluationError(`Unknown column "${text}" in the current row context.`)
  }
  if (ambiguous && wantedTable === null) {
    throw new EvaluationError(
      `Column "${name}" is ambiguous — qualify it with a table name or alias.`,
    )
  }
  return matchIndex
}

function resolveColumn(
  table: string | null,
  name: string,
  text: string,
  ctx: RowContext,
): unknown {
  return ctx.values[resolveColumnIndex(table, name, text, ctx)]
}

function columnMetaOf(expr: Expression, ctx: RowContext): ColumnMeta | null {
  if (expr.kind === 'subquery') return ctx.subqueryColumnMeta?.get(expr.id) ?? null
  if (expr.kind !== 'column') return null
  try {
    const index = resolveColumnIndex(expr.table, expr.name, expr.text, ctx)
    return ctx.columnMeta?.[index] ?? null
  } catch {
    return null
  }
}

export function affinityOfExpression(expr: Expression, ctx: RowContext): ColumnMeta['affinity'] {
  if (expr.kind === 'collate') return affinityOfExpression(expr.operand, ctx)
  return columnMetaOf(expr, ctx)?.affinity ?? null
}

export function explicitCollationOf(expr: Expression): CollationName | null {
  return expr.kind === 'collate' ? expr.collation : null
}

function assertSupportedCollation(meta: ColumnMeta): void {
  if (meta.unsupportedCollation !== undefined) {
    throw new EvaluationError(
      `Column collation "${meta.unsupportedCollation}" is not reproducible by the visualizer; only BINARY and NOCASE are supported.`,
    )
  }
}

function declaredCollationOf(expr: Expression, ctx: RowContext): CollationName | null {
  const meta = columnMetaOf(expr, ctx)
  if (meta === null) return null
  assertSupportedCollation(meta)
  return meta.collation
}

export function comparisonCollation(
  left: Expression,
  right: Expression,
  ctx: RowContext,
): CollationName {
  return (
    explicitCollationOf(left) ??
    explicitCollationOf(right) ??
    declaredCollationOf(left, ctx) ??
    declaredCollationOf(right, ctx) ??
    'BINARY'
  )
}

export function collationOfExpression(expr: Expression, ctx: RowContext): CollationName {
  return explicitCollationOf(expr) ?? declaredCollationOf(expr, ctx) ?? 'BINARY'
}

export function metadataOfExpression(expr: Expression, ctx: RowContext): ColumnMeta {
  if (expr.kind === 'collate') {
    const meta = { ...metadataOfExpression(expr.operand, ctx) }
    delete meta.unsupportedCollation
    return { ...meta, collation: expr.collation }
  }
  const meta = columnMetaOf(expr, ctx)
  if (meta !== null) return { ...meta }
  return { affinity: null, collation: 'BINARY' }
}

interface ComparisonOperand {
  value: unknown
  affinity: ColumnMeta['affinity']
  explicitCollation: CollationName | null
  declaredCollation: CollationName | null
  numberKind?: 'integer' | 'real'
}

function operandOf(expr: Expression, ctx: RowContext): ComparisonOperand {
  const value = evaluateExpression(expr, ctx)
  const meta = columnMetaOf(expr, ctx)
  if (meta !== null) assertSupportedCollation(meta)
  return {
    value,
    affinity: affinityOfExpression(expr, ctx),
    explicitCollation: explicitCollationOf(expr),
    declaredCollation: meta?.collation ?? null,
    numberKind:
      expr.kind === 'literal' ? expr.numberKind : undefined,
  }
}

function isNumericAffinity(affinity: ColumnMeta['affinity']): boolean {
  return affinity === 'INTEGER' || affinity === 'REAL' || affinity === 'NUMERIC'
}

function compareOperands(left: ComparisonOperand, right: ComparisonOperand): number {
  let leftValue = left.value
  let rightValue = right.value
  const leftAffinity = left.affinity
  const rightAffinity = right.affinity

  if (
    isNumericAffinity(leftAffinity) &&
    (rightAffinity === null || rightAffinity === 'TEXT' || rightAffinity === 'BLOB')
  ) {
    rightValue = applyNumericAffinity(rightValue, right.numberKind)
  } else if (
    isNumericAffinity(rightAffinity) &&
    (leftAffinity === null || leftAffinity === 'TEXT' || leftAffinity === 'BLOB')
  ) {
    leftValue = applyNumericAffinity(leftValue, left.numberKind)
  } else if (leftAffinity === 'TEXT' && rightAffinity === null) {
    rightValue = applyTextAffinity(rightValue, right.numberKind)
  } else if (rightAffinity === 'TEXT' && leftAffinity === null) {
    leftValue = applyTextAffinity(leftValue, left.numberKind)
  }

  const collation =
    left.explicitCollation ??
    right.explicitCollation ??
    left.declaredCollation ??
    right.declaredCollation ??
    'BINARY'
  return compareValues(leftValue, rightValue, collation)
}

function verdictOf(value: unknown): EvalVerdict {
  if (value === null || value === undefined) return 'unknown'
  if (typeof value === 'number') return value !== 0 ? 'true' : 'false'
  if (typeof value === 'string') return toSqliteNumber(value) !== 0 ? 'true' : 'false'
  return value ? 'true' : 'false'
}

function notVerdict(verdict: EvalVerdict): EvalVerdict {
  if (verdict === 'true') return 'false'
  if (verdict === 'false') return 'true'
  return 'unknown'
}

function andVerdicts(a: EvalVerdict, b: EvalVerdict): EvalVerdict {
  if (a === 'false' || b === 'false') return 'false'
  if (a === 'unknown' || b === 'unknown') return 'unknown'
  return 'true'
}

function verdictFromOrder(operator: ComparisonExpr['operator'], order: number): EvalVerdict {
  let result: boolean
  switch (operator) {
    case '=':
      result = order === 0
      break
    case '!=':
    case '<>':
      result = order !== 0
      break
    case '>':
      result = order > 0
      break
    case '<':
      result = order < 0
      break
    case '>=':
      result = order >= 0
      break
    case '<=':
      result = order <= 0
      break
    default:
      throw new EvaluationError(`Operator "${operator}" is not a scalar comparison.`)
  }
  return result ? 'true' : 'false'
}

function compareVerdict(
  operator: ComparisonExpr['operator'],
  left: ComparisonOperand,
  right: ComparisonOperand,
): EvalVerdict {
  if (operator === 'IS' || operator === 'IS NOT') {
    const leftNull = left.value === null || left.value === undefined
    const rightNull = right.value === null || right.value === undefined
    let equal: boolean
    if (leftNull && rightNull) equal = true
    else if (leftNull !== rightNull) equal = false
    else equal = compareOperands(left, right) === 0
    if (operator === 'IS NOT') equal = !equal
    return equal ? 'true' : 'false'
  }

  if (
    left.value === null ||
    left.value === undefined ||
    right.value === null ||
    right.value === undefined
  ) {
    return 'unknown'
  }
  return verdictFromOrder(operator, compareOperands(left, right))
}

function inOperandsVerdict(
  left: ComparisonOperand,
  items: readonly ComparisonOperand[],
  negated: boolean,
): EvalVerdict {
  if (items.length === 0) return negated ? 'true' : 'false'
  if (left.value === null || left.value === undefined) return 'unknown'
  let sawNull = false
  for (const item of items) {
    if (item.value === null || item.value === undefined) {
      sawNull = true
      continue
    }
    if (compareOperands(left, item) === 0) {
      return negated ? 'false' : 'true'
    }
  }
  if (sawNull) return 'unknown'
  return negated ? 'true' : 'false'
}

function inVerdict(
  leftExpr: Expression,
  list: ListExpr,
  negated: boolean,
  ctx: RowContext,
): EvalVerdict {
  return inOperandsVerdict(
    operandOf(leftExpr, ctx),
    list.exprs.map((item) => operandOf(item, ctx)),
    negated,
  )
}

function subqueryOperands(
  values: readonly unknown[],
  meta: ColumnMeta | undefined,
): ComparisonOperand[] {
  return values.map((value) => ({
    value,
    affinity: meta?.affinity ?? null,
    explicitCollation: null,
    declaredCollation: meta?.collation ?? null,
  }))
}

function likeVerdict(left: unknown, pattern: unknown, negated: boolean): EvalVerdict {
  if (left === null || left === undefined || pattern === null || pattern === undefined) {
    return 'unknown'
  }
  const regex = likeToRegex(String(pattern))
  const matches = regex.test(String(left))
  return (negated ? !matches : matches) ? 'true' : 'false'
}

function betweenVerdict(
  leftExpr: Expression,
  lowExpr: Expression,
  highExpr: Expression,
  negated: boolean,
  ctx: RowContext,
): EvalVerdict {
  const left = operandOf(leftExpr, ctx)
  const geLow = compareVerdict('>=', left, operandOf(lowExpr, ctx))
  const leHigh = compareVerdict('<=', left, operandOf(highExpr, ctx))
  const inside = andVerdicts(geLow, leHigh)
  return negated ? notVerdict(inside) : inside
}

export function evaluateExpression(expr: Expression, ctx: RowContext): unknown {
  switch (expr.kind) {
    case 'literal':
      return expr.value === undefined ? null : expr.value
    case 'column':
      return resolveColumn(expr.table, expr.name, expr.text, ctx)
    case 'star':
      throw new EvaluationError('A "*" wildcard has no single value to evaluate.')
    case 'aggregate': {
      const precomputed = ctx.aggregates?.[expr.text]
      if (precomputed === undefined && !(expr.text in (ctx.aggregates ?? {}))) {
        throw new EvaluationError(
          `Aggregate ${expr.text} cannot be evaluated per-row — it is computed per group.`,
        )
      }
      return precomputed ?? null
    }
    case 'list':
      throw new EvaluationError('A value list can only be evaluated as part of IN or BETWEEN.')
    case 'subquery': {
      const values = ctx.subqueryValues
      if (values === undefined || !values.has(expr.id)) {
        throw new EvaluationError(
          `Subquery ${expr.text} has not been evaluated in this context.`,
        )
      }
      return values.get(expr.id)
    }
    case 'in_subquery': {
      const values = ctx.subqueryValues?.get(expr.subquery.id)
      if (!Array.isArray(values)) {
        throw new EvaluationError(
          `Subquery ${expr.subquery.text} has not been evaluated in this context.`,
        )
      }
      const verdict = inOperandsVerdict(
        operandOf(expr.left, ctx),
        subqueryOperands(values, ctx.subqueryColumnMeta?.get(expr.subquery.id)),
        expr.operator === 'NOT IN',
      )
      return verdict === 'unknown' ? null : verdict === 'true'
    }
    case 'exists_subquery': {
      const exists = ctx.subqueryValues?.get(expr.subquery.id)
      if (typeof exists !== 'boolean') {
        throw new EvaluationError(
          `Subquery ${expr.subquery.text} has not been evaluated in this context.`,
        )
      }
      return expr.negated ? !exists : exists
    }
    case 'not': {
      const verdict = notVerdict(evaluateCondition(expr.operand, ctx))
      return verdict === 'unknown' ? null : verdict === 'true'
    }
    case 'logical': {
      if (expr.operator === 'AND') {
        const left = evaluateCondition(expr.left, ctx)
        if (left === 'false') return false
        const right = evaluateCondition(expr.right, ctx)
        const combined = andVerdicts(left, right)
        return combined === 'unknown' ? null : combined === 'true'
      }
      const left = evaluateCondition(expr.left, ctx)
      if (left === 'true') return true
      const right = evaluateCondition(expr.right, ctx)
      const combined =
        right === 'true'
          ? 'true'
          : left === 'unknown' || right === 'unknown'
            ? 'unknown'
            : 'false'
      return combined === 'unknown' ? null : combined === 'true'
    }
    case 'comparison': {
      const op = expr.operator
      if (op === 'IN' || op === 'NOT IN') {
        if (expr.right.kind !== 'list') {
          throw new EvaluationError('IN requires a parenthesized value list.')
        }
        const verdict = inVerdict(expr.left, expr.right, op === 'NOT IN', ctx)
        return verdict === 'unknown' ? null : verdict === 'true'
      }
      if (op === 'LIKE' || op === 'NOT LIKE') {
        const verdict = likeVerdict(
          evaluateExpression(expr.left, ctx),
          evaluateExpression(expr.right, ctx),
          op === 'NOT LIKE',
        )
        return verdict === 'unknown' ? null : verdict === 'true'
      }
      if (op === 'BETWEEN' || op === 'NOT BETWEEN') {
        if (expr.right.kind !== 'list' || expr.right.exprs.length !== 2) {
          throw new EvaluationError('BETWEEN requires exactly two bounds.')
        }
        const low = expr.right.exprs[0] as Expression
        const high = expr.right.exprs[1] as Expression
        const verdict = betweenVerdict(
          expr.left,
          low,
          high,
          op === 'NOT BETWEEN',
          ctx,
        )
        return verdict === 'unknown' ? null : verdict === 'true'
      }
      const verdict = compareVerdict(
        op,
        operandOf(expr.left, ctx),
        operandOf(expr.right, ctx),
      )
      return verdict === 'unknown' ? null : verdict === 'true'
    }
    case 'collate':
      return evaluateExpression(expr.operand, ctx)
    case 'arithmetic': {
      const left = evaluateExpression(expr.left, ctx)
      const right = evaluateExpression(expr.right, ctx)
      if (left === null || right === null) return null
      const a = toSqliteNumber(left)
      const b = toSqliteNumber(right)
      switch (expr.operator) {
        case '+':
          return a + b
        case '-':
          return a - b
        case '*':
          return a * b
        case '/': {
          if (b === 0) return null
          if (isIntegerValue(left) && isIntegerValue(right)) return Math.trunc(a / b)
          return a / b
        }
        case '%': {
          if (b === 0) return null
          return a % b
        }
      }
      break
    }
    case 'unary_minus': {
      const value = evaluateExpression(expr.operand, ctx)
      if (value === null) return null
      return -toSqliteNumber(value)
    }
  }
}

export function evaluateCondition(expr: Expression, ctx: RowContext): EvalVerdict {
  return verdictOf(evaluateExpression(expr, ctx))
}

function distinctValues(values: unknown[], collation: CollationName): unknown[] {
  const seen = new Set<string>()
  const unique: unknown[] = []
  for (const value of values) {
    const key = rowKey([normalizeKeyValue(value, collation)])
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(value)
  }
  return unique
}

export function evaluateAggregate(
  call: AggregateCall,
  rows: RowContext[],
): unknown {
  if (call.name === 'COUNT' && call.argument === null) {
    return rows.length // COUNT(*)
  }
  if (call.argument === null) {
    throw new EvaluationError(`${call.name}(*) is not a valid aggregate call.`)
  }
  const values: unknown[] = []
  for (const row of rows) {
    const value = evaluateExpression(call.argument, row)
    if (value !== null && value !== undefined) values.push(value)
  }
  const collation =
    (call.distinct || call.name === 'MIN' || call.name === 'MAX') && rows.length > 0
      ? collationOfExpression(call.argument, rows[0] as RowContext)
      : 'BINARY'
  const considered = call.distinct ? distinctValues(values, collation) : values
  switch (call.name) {
    case 'COUNT':
      return considered.length
    case 'SUM': {
      if (considered.length === 0) return null
      return considered.reduce<number>((sum, value) => sum + toSqliteNumber(value), 0)
    }
    case 'AVG': {
      if (considered.length === 0) return null
      const sum = considered.reduce<number>((acc, value) => acc + toSqliteNumber(value), 0)
      return sum / considered.length
    }
    case 'MIN': {
      if (considered.length === 0) return null
      let min = considered[0] as unknown
      for (const value of considered) {
        if (compareValues(value, min, collation) < 0) min = value
      }
      return min
    }
    case 'MAX': {
      if (considered.length === 0) return null
      let max = considered[0] as unknown
      for (const value of considered) {
        if (compareValues(value, max, collation) > 0) max = value
      }
      return max
    }
  }
}
