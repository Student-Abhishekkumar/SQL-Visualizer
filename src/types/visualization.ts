import type { StatementType } from './query'

export type VisualizedStage =
  | 'FROM'
  | 'JOIN'
  | 'WHERE'
  | 'GROUP_BY'
  | 'HAVING'
  | 'SELECT'
  | 'DISTINCT'
  | 'COMPOUND'
  | 'ORDER_BY'
  | 'LIMIT'
  | 'TARGET'
  | 'INPUT'
  | 'COLUMN_MAPPING'
  | 'INSERT'
  | 'MATCHED_ROWS'
  | 'SET'
  | 'CHANGED_ROWS'
  | 'UNCHANGED_ROWS'
  | 'DELETE'
  | 'RETAINED_ROWS'
  | 'FINAL_TABLE'
  | 'DATABASE'
  | 'TABLE_DEFINITION'
  | 'COLUMN_DEFINITIONS'
  | 'CONSTRAINTS'
  | 'CREATE_TABLE'
  | 'ORIGINAL_SCHEMA'
  | 'ALTER_OPERATION'
  | 'SCHEMA_TRANSFORMATION'
  | 'RESULTING_SCHEMA'
  | 'DROP_TABLE'
  | 'REMOVED_TABLE'
  | 'REMAINING_SCHEMA'
  | 'INDEX_DEFINITION'
  | 'CREATE_INDEX'
  | 'INDEX_METADATA'
  | 'EXISTING_INDEX'
  | 'DROP_INDEX'
  | 'REMAINING_INDEXES'

export const STAGE_ORDER: readonly VisualizedStage[] = [
  'FROM',
  'JOIN',
  'WHERE',
  'GROUP_BY',
  'HAVING',
  'SELECT',
  'DISTINCT',
  'COMPOUND',
  'ORDER_BY',
  'LIMIT',
  'TARGET',
  'INPUT',
  'COLUMN_MAPPING',
  'INSERT',
  'MATCHED_ROWS',
  'SET',
  'CHANGED_ROWS',
  'UNCHANGED_ROWS',
  'DELETE',
  'RETAINED_ROWS',
  'FINAL_TABLE',
  'DATABASE',
  'TABLE_DEFINITION',
  'COLUMN_DEFINITIONS',
  'CONSTRAINTS',
  'CREATE_TABLE',
  'ORIGINAL_SCHEMA',
  'ALTER_OPERATION',
  'SCHEMA_TRANSFORMATION',
  'RESULTING_SCHEMA',
  'DROP_TABLE',
  'REMOVED_TABLE',
  'REMAINING_SCHEMA',
  'INDEX_DEFINITION',
  'CREATE_INDEX',
  'INDEX_METADATA',
  'EXISTING_INDEX',
  'DROP_INDEX',
  'REMAINING_INDEXES',
]

export type StageStatus = 'pending' | 'active' | 'completed' | 'skipped' | 'unsupported'

export type QueryBlockId = string

export type QueryBlockKind = 'root' | 'scalar' | 'in' | 'exists' | 'cte' | 'compound' | 'derived'

export interface QueryBlockRef {
  id: QueryBlockId
  kind: QueryBlockKind
  parentId: QueryBlockId | null
  depth: number
  consumingStage: VisualizedStage | null
}

export interface DetectedConstruct {
  kind: string
  detail?: string
}

export interface VisualizationCapability {
  supported: boolean
  supportedStages: VisualizedStage[]
  unsupportedFeatures: DetectedConstruct[]
  warnings: DetectedConstruct[]
  detected: DetectedConstruct[]
  isReadOnly: boolean
  hasAggregation: boolean
  hasJoin: boolean
  estimatedComplexity: 'small' | 'medium' | 'large' | 'unknown'
  unsupportedReason?: string
}

export interface VisualizedRow {
  id: string
  values: unknown[]
}

export type RowColumns = string[]

export interface GroupSnapshot {
  index: number
  key: string
  keyValues: unknown[]
  rowIds: string[]
  aggregates: Record<string, unknown>
}

export type RowRole =
  | 'unchanged'
  | 'accepted'
  | 'filtered'
  | 'duplicated'
  | 'selected'
  | 'skipped'
  | 'grouped'
  | 'inserted'
  | 'changed'
  | 'deleted'
  | 'retained'
  | 'mapped'

export interface HighlightInfo {
  rowIds: string[]
  columnIndexes?: number[]
}

export interface StageSnapshot {
  stage: VisualizedStage
  blockId?: QueryBlockId
  compoundOperationId?: string
  label: string
  columns: RowColumns
  rows: VisualizedRow[]
  removedRows: VisualizedRow[]
  roles: Record<string, RowRole>
  groups: GroupSnapshot[]
  explanation: string
  inputRowCount: number
  outputRowCount: number
  truncated: boolean
  incomplete?: boolean
  schema?: DdlSchemaState
  incompleteReasons?: string[]
}

export type VisualizationEventType =
  | 'QUERY_STARTED'
  | 'SOURCE_TABLE_LOADED'
  | 'ROW_EVALUATED'
  | 'ROW_ACCEPTED'
  | 'ROW_FILTERED'
  | 'GROUP_CREATED'
  | 'AGGREGATE_CALCULATED'
  | 'GROUP_FILTERED'
  | 'COLUMN_PROJECTED'
  | 'DUPLICATE_DETECTED'
  | 'ROW_SORTED'
  | 'ROW_SKIPPED'
  | 'ROW_SELECTED'
  | 'STAGE_COMPLETED'
  | 'QUERY_VISUALIZATION_COMPLETED'
  | (string & {})

export interface VisualizationEvent {
  id: string
  type: VisualizationEventType
  description: string
  stage: VisualizedStage | null
  blockId?: QueryBlockId
  compoundOperationId?: string
  payload?: {
    rowId?: string
    condition?: string
    verdict?: 'true' | 'false' | 'unknown'
    groupKey?: string
    aggregateName?: string
    aggregateValue?: unknown
    fromIndex?: number
    toIndex?: number
  }
  snapshot?: StageSnapshot
}

export interface TraceSourceTable {
  name: string
  alias: string | null
  columns: string[]
  rowCount: number
  previewRows: VisualizedRow[]
  role: 'from' | 'join' | 'subquery' | 'cte'
  joinType: 'INNER JOIN' | 'LEFT JOIN' | 'CROSS JOIN' | null
  on: string | null
  queryId?: string
  consumerStage?: VisualizedStage | null
  realRowCount?: number | null
  incomplete?: boolean
  incompleteReasons?: string[]
}

export type NestedQueryKind = 'scalar' | 'in' | 'exists' | 'cte' | 'compound'

export type SetOperator = 'UNION' | 'UNION ALL' | 'INTERSECT' | 'EXCEPT'

export interface CompoundBranchRef {
  blockId: QueryBlockId
  operator: SetOperator | null
}

export interface CompoundOperationTrace {
  id: string
  operator: SetOperator
  rightBranchIndex: number
  rightBlockId: QueryBlockId
  leftRows: VisualizedRow[]
  rightRows: VisualizedRow[]
  snapshot: StageSnapshot
}

export interface CompoundTraceInfo {
  branches: CompoundBranchRef[]
  operations?: CompoundOperationTrace[]
}

export interface NestedQueryDependency {
  blockId: QueryBlockId
  stage: VisualizedStage
  viaBlockId?: QueryBlockId
  referenceStage?: VisualizedStage
}

export interface NestedQueryTrace {
  id: string
  kind: NestedQueryKind
  label: string
  sql: string
  stageSnapshots: StageSnapshot[]
  finalColumns: RowColumns
  finalRows: VisualizedRow[]
  parentStage: VisualizedStage | null
  consumingStage?: VisualizedStage | null
  parentId?: QueryBlockId
  depth?: number
  correlated: boolean
  note?: string
  events?: VisualizationEvent[]
  status?: 'complete' | 'unsupported'
  unavailableReasons?: string[]
  truncated?: boolean
  incomplete?: boolean
  incompleteReasons?: string[]
  hasDeterministicOrder?: boolean
  cteName?: string
  cteColumns?: string[] | null
  setOperator?: SetOperator | null
  dependencies?: NestedQueryDependency[]
}

export interface DmlColumnMapping {
  inputIndex: number | null
  inputColumn: string | null
  targetColumn: string
  targetIndex: number
}

export interface DmlTraceInfo {
  operation: 'INSERT' | 'UPDATE' | 'DELETE'
  targetTable: string
  inputKind: 'VALUES' | 'SELECT' | 'DEFAULT VALUES' | 'TABLE'
  columnMappings: DmlColumnMapping[]
  matchedRowIds: string[]
  changedRowIds: string[]
  unchangedRowIds: string[]
  insertedRowIds: string[]
  deletedRowIds: string[]
  affectedRowCount: number
  finalRowCount: number
}

export interface DdlColumnState {
  name: string
  declaredType: string
  affinity: 'INTEGER' | 'TEXT' | 'REAL' | 'NUMERIC' | 'BLOB'
  notNull: boolean
  primaryKeyPosition: number
  defaultSql: string | null
  unique: boolean
  foreignKeys: Array<{ targetTable: string; targetColumn: string | null; onUpdate: string; onDelete: string }>
}

export interface DdlIndexState {
  name: string
  tableName: string
  unique: boolean
  origin: 'created' | 'unique' | 'primary-key'
  columns: (string | null)[]
  sql: string | null
}

export interface DdlTableState {
  name: string
  sql: string | null
  columns: DdlColumnState[]
  indexes: DdlIndexState[]
  rowCount: number
  rows: unknown[][]
}

export interface DdlCatalogObject {
  type: 'table' | 'index' | 'view' | 'trigger'
  name: string
  tableName: string
  sql: string | null
}

export interface DdlSchemaState {
  catalog: DdlCatalogObject[]
  table: DdlTableState | null
  index: DdlIndexState | null
}

export type DdlOperation =
  | 'CREATE_TABLE' | 'ALTER_TABLE' | 'DROP_TABLE' | 'CREATE_INDEX' | 'DROP_INDEX'

export interface DdlTraceInfo {
  operation: DdlOperation
  objectType: 'TABLE' | 'INDEX'
  objectName: string
  targetTable: string | null
  noOp: boolean
  rowDataChanged: boolean
  before: DdlSchemaState
  after: DdlSchemaState
}

export interface VisualizationTrace {
  query: string
  statementType: StatementType
  capability: VisualizationCapability
  rootBlockId?: QueryBlockId
  stages: VisualizedStage[]
  events: VisualizationEvent[]
  stageSnapshots: StageSnapshot[]
  sourceTables: TraceSourceTable[]
  nestedQueries?: NestedQueryTrace[]
  compound?: CompoundTraceInfo
  dml?: DmlTraceInfo
  ddl?: DdlTraceInfo
  totalSteps: number
  finalRows: VisualizedRow[]
  finalColumns: RowColumns
  hasDeterministicOrder: boolean
  truncated: boolean
  incomplete?: boolean
  incompleteReasons?: string[]
}

export interface ValidationResult {
  validated: boolean
  method: 'ordered' | 'unordered'
  detail?: string
  actualColumns?: string[]
  actualRowCount?: number
  nested?: NestedBlockValidation[]
  incomplete?: boolean
  incompleteReasons?: string[]
}

export interface NestedBlockValidation {
  blockId: QueryBlockId
  label: string
  validated: boolean
  method: 'ordered' | 'unordered'
  skipped?: boolean
  detail?: string
  incomplete?: boolean
}

export interface VisualizationViewState {
  eventIndex: number
  event: VisualizationEvent | null
  snapshot: StageSnapshot | null
  activeStage: VisualizedStage | null
  completedStages: StageSnapshot[]
  completedStageKeys: string[]
  activeStageKey: string | null
  blockId: QueryBlockId | null
  finished: boolean
}

export interface VisualizationEngine {
  readonly name: string
  canVisualize(query: string): boolean
  buildTrace(query: string): VisualizationTrace | null
}
