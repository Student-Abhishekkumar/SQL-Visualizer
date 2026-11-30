import { hasExecutableContent } from '../../utils/queryHelpers'

export type CompoundOperator = 'UNION' | 'UNION ALL' | 'INTERSECT' | 'EXCEPT'

export interface CompoundSegment {
  sql: string
  operator: CompoundOperator | null
}

export interface CompoundTail {
  orderBy: string | null
  limit: string | null
}

export interface CompoundSplit {
  segments: CompoundSegment[]
  tail: CompoundTail
}

export type CompoundSplitOutcome =
  | ({ ok: true } & CompoundSplit)
  | { ok: false; reason: string }

interface OperatorMark {
  operator: CompoundOperator
  start: number
  end: number
}

type ClauseKind = 'ORDER_BY' | 'LIMIT' | 'OFFSET'

interface ClauseMark {
  kind: ClauseKind
  start: number
}

interface ScanResult {
  operators: OperatorMark[]
  clauses: ClauseMark[]
  operatorLike: boolean
  nestedOperatorLike: boolean
  malformed: string | null
}

function isSetOperatorKeyword(word: string): word is CompoundOperator {
  return word === 'UNION' || word === 'INTERSECT' || word === 'EXCEPT'
}

function isWordStart(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    ch === '_'
  )
}

function isWordPart(ch: string): boolean {
  return isWordStart(ch) || (ch >= '0' && ch <= '9') || ch === '$'
}

function wordEnd(sql: string, start: number): number {
  let index = start
  while (index < sql.length && isWordPart(sql[index] as string)) index++
  return index
}

function wordAt(sql: string, start: number): string {
  if (start >= sql.length || !isWordStart(sql[start] as string)) return ''
  return sql.slice(start, wordEnd(sql, start)).toUpperCase()
}

function lineCommentEnd(sql: string, start: number): number {
  const newline = sql.indexOf('\n', start)
  return newline === -1 ? sql.length : newline + 1
}

function skipTrivia(sql: string, start: number): number {
  let index = start
  while (index < sql.length) {
    const ch = sql[index] as string
    if (
      ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' ||
      ch === '\f' || ch === '\v'
    ) {
      index++
      continue
    }
    if (ch === '-' && sql[index + 1] === '-') {
      index = lineCommentEnd(sql, index)
      continue
    }
    if (ch === '/' && sql[index + 1] === '*') {
      const end = sql.indexOf('*/', index + 2)
      if (end === -1) return sql.length
      index = end + 2
      continue
    }
    break
  }
  return index
}

function quoteLabel(quote: string): string {
  if (quote === "'") return 'string literal'
  if (quote === '"') return 'quoted identifier'
  return 'backtick identifier'
}

function quotedEnd(sql: string, start: number, quote: string): number {
  let index = start + 1
  while (index < sql.length) {
    if (sql[index] === quote) {
      if (sql[index + 1] === quote) {
        index += 2
        continue
      }
      return index + 1
    }
    index++
  }
  return -1
}

function scanSql(sql: string): ScanResult {
  const operators: OperatorMark[] = []
  const clauses: ClauseMark[] = []
  let operatorLike = false
  let nestedOperatorLike = false
  let malformed: string | null = null
  let sawLimit = false
  let depth = 0
  let index = 0
  const length = sql.length

  const fail = (reason: string): void => {
    if (malformed === null) malformed = reason
  }

  while (index < length) {
    const ch = sql[index] as string

    if (ch === '-' && sql[index + 1] === '-') {
      index = lineCommentEnd(sql, index)
      continue
    }

    if (ch === '/' && sql[index + 1] === '*') {
      const end = sql.indexOf('*/', index + 2)
      if (end === -1) {
        fail('Unterminated block comment.')
        break
      }
      index = end + 2
      continue
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      const end = quotedEnd(sql, index, ch)
      if (end === -1) {
        fail(`Unterminated ${quoteLabel(ch)}.`)
        break
      }
      index = end
      continue
    }

    if (ch === '[') {
      const end = sql.indexOf(']', index + 1)
      if (end === -1) {
        fail('Unterminated bracket identifier.')
        break
      }
      index = end + 1
      continue
    }

    if (ch === '(') {
      depth++
      index++
      continue
    }

    if (ch === ')') {
      if (depth === 0) fail('Unbalanced closing parenthesis.')
      else depth--
      index++
      continue
    }

    if (isWordStart(ch)) {
      const start = index
      const end = wordEnd(sql, start)
      const word = sql.slice(start, end).toUpperCase()

      if (depth > 0) {
        if (isSetOperatorKeyword(word)) nestedOperatorLike = true
        index = end
        continue
      }

      if (isSetOperatorKeyword(word)) {
        operatorLike = true
        const afterKeyword = skipTrivia(sql, end)
        const nextWord = wordAt(sql, afterKeyword)

        if (nextWord === 'ALL') {
          const allEnd = wordEnd(sql, afterKeyword)
          if (word === 'UNION') {
            operators.push({ operator: 'UNION ALL', start, end: allEnd })
            index = allEnd
            continue
          }
          fail(`${word} ALL is not supported by SQLite; only ${word} is.`)
          index = allEnd
          continue
        }

        if (nextWord === 'DISTINCT') {
          fail(
            word === 'UNION'
              ? 'UNION DISTINCT is not supported by SQLite; UNION already removes duplicates.'
              : `${word} DISTINCT is not supported by SQLite; only ${word} is.`,
          )
          index = wordEnd(sql, afterKeyword)
          continue
        }

        operators.push({ operator: word, start, end })
        index = end
        continue
      }

      if (word === 'ORDER') {
        const afterKeyword = skipTrivia(sql, end)
        if (wordAt(sql, afterKeyword) === 'BY') {
          clauses.push({ kind: 'ORDER_BY', start })
        }
      } else if (word === 'LIMIT') {
        clauses.push({ kind: 'LIMIT', start })
        sawLimit = true
      } else if (word === 'OFFSET' && sawLimit) {
        clauses.push({ kind: 'OFFSET', start })
      }

      index = end
      continue
    }

    index++
  }

  if (depth !== 0) fail('Unbalanced parentheses in the compound query.')

  return { operators, clauses, operatorLike, nestedOperatorLike, malformed }
}

export function hasCompoundOperator(sql: string): boolean {
  const scan = scanSql(sql)
  return scan.operatorLike || scan.nestedOperatorLike
}

export function splitCompoundQuery(sql: string): CompoundSplitOutcome | null {
  const scan = scanSql(sql)

  if (scan.operators.length === 0 && !scan.operatorLike) return null
  if (scan.malformed !== null) return { ok: false, reason: scan.malformed }
  if (scan.operators.length === 0) return null

  const lastOperator = scan.operators[scan.operators.length - 1] as OperatorMark

  const tailClauses: ClauseMark[] = []
  for (const clause of scan.clauses) {
    if (clause.start < lastOperator.start) {
      return {
        ok: false,
        reason:
          'ORDER BY, LIMIT and OFFSET must follow the final set operator; ' +
          'they cannot target an individual branch.',
      }
    }
    tailClauses.push(clause)
  }

  const orderClauses = tailClauses.filter((clause) => clause.kind === 'ORDER_BY')
  const limitClauses = tailClauses.filter((clause) => clause.kind === 'LIMIT')
  const offsetClauses = tailClauses.filter((clause) => clause.kind === 'OFFSET')

  if (orderClauses.length > 1) {
    return { ok: false, reason: 'A compound query can have only one ORDER BY clause.' }
  }
  if (limitClauses.length > 1) {
    return { ok: false, reason: 'A compound query can have only one LIMIT clause.' }
  }
  if (offsetClauses.length > 1) {
    return { ok: false, reason: 'A compound query can have only one OFFSET clause.' }
  }

  const orderStart = orderClauses[0]?.start
  const limitStart = limitClauses[0]?.start
  const offsetStart = offsetClauses[0]?.start

  if (orderStart !== undefined && limitStart !== undefined && orderStart > limitStart) {
    return { ok: false, reason: 'ORDER BY must precede LIMIT in a compound query.' }
  }

  const tailStart = Math.min(
    orderStart ?? sql.length,
    limitStart ?? sql.length,
    offsetStart ?? sql.length,
  )

  const segments: CompoundSegment[] = []
  for (let branch = 0; branch < scan.operators.length + 1; branch++) {
    const start =
      branch === 0 ? 0 : (scan.operators[branch - 1] as OperatorMark).end
    const end =
      branch === scan.operators.length
        ? tailStart
        : (scan.operators[branch] as OperatorMark).start
    const text = sql.slice(start, end).trim()

    if (!hasExecutableContent(text)) {
      return {
        ok: false,
        reason: `Branch ${branch + 1} is empty; every set operator needs a query on both sides.`,
      }
    }
    if (text.startsWith('(')) {
      return {
        ok: false,
        reason: 'Parenthesized set-operation branches are not supported by SQLite.',
      }
    }

    segments.push({
      sql: text,
      operator:
        branch === 0 ? null : (scan.operators[branch - 1] as OperatorMark).operator,
    })
  }

  const orderBy =
    orderStart === undefined
      ? null
      : sql.slice(orderStart, limitStart ?? sql.length).trim()
  const limit = limitStart === undefined ? null : sql.slice(limitStart).trim()

  return { ok: true, segments, tail: { orderBy, limit } }
}
