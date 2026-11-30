export interface ColumnSchema {
  name: string
  type: string
  notNull: boolean
  isPrimaryKey: boolean
  isForeignKey: boolean
  foreignKey?: ForeignKeyReference
}

export interface ForeignKeyReference {
  table: string
  column: string
}

export interface IndexSchema {
  name: string
  unique: boolean
  origin: 'pk' | 'unique' | 'created'
  columns: string[]
}

export interface TableSchema {
  name: string
  columns: ColumnSchema[]
  rowCount: number
  indexes: IndexSchema[]
  sql?: string
}

export interface DatabaseSchema {
  name: string
  tables: TableSchema[]
  views: string[]
  triggers: string[]
}

export type DatabaseStatus =
  | 'uninitialized'
  | 'initializing'
  | 'ready'
  | 'error'

export type DatabaseTemplateId = 'blank' | 'example' | 'custom' | 'imported'

export interface DatabaseInfo {
  id: string
  name: string
  description: string
  template: DatabaseTemplateId
  createdAt: number
  updatedAt: number
  tableCount: number
  rowCount: number
  sizeBytes: number
  setupSql?: string
}
