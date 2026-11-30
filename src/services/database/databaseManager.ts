import type {
  DatabaseInfo,
  DatabaseSchema,
  DatabaseTemplateId,
} from '../../types/database'
import {
  deleteDatabaseRecord,
  deleteDatabaseSnapshot,
  loadActiveDatabaseId,
  loadDatabaseRecords,
  loadDatabaseSnapshot,
  saveActiveDatabaseId,
  saveDatabaseRecord,
  saveDatabaseSnapshot,
} from '../persistence/persistenceService'
import { buildSqlDump } from './databaseDump'
import {
  getDatabaseSchema,
  getSchemaStats,
} from './schemaService'
import { SQLiteDatabase, loadSqlJs } from './sqliteService'
import {
  EXAMPLE_DATABASE_DESCRIPTION,
  EXAMPLE_DATABASE_NAME,
  templateSetupSql,
  type UserDatabaseTemplateId,
} from './templates'

export type SqlJsConfig = Parameters<typeof SQLiteDatabase.create>[0]

const MAX_NAME_LENGTH = 60
const UNSAFE_NAME_CHARACTERS = /[\\/:*?"<>|]/
const UNSAFE_FILE_CHARACTERS = '\\/:*?"<>|'
const SQLITE_HEADER = 'SQLite format 3\u0000'

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) <= 0x1f) return true
  }
  return false
}

function stripUnsafeCharacters(value: string, replacement: string): string {
  let result = ''
  for (const character of value) {
    const code = character.charCodeAt(0)
    result +=
      code <= 0x1f || UNSAFE_FILE_CHARACTERS.includes(character)
        ? replacement
        : character
  }
  return result
}

let liveDatabase: SQLiteDatabase | null = null
let activeDatabaseId: string | null = null
let databases: DatabaseInfo[] = []
let initPromise: Promise<InitResult> | null = null

export interface InitResult {
  schema: DatabaseSchema | null
  activeDatabaseId: string | null
  restored: boolean
  databases: DatabaseInfo[]
}

export interface CreateDatabaseInput {
  name: string
  description?: string
  template: UserDatabaseTemplateId
  setupSql?: string
}

export interface ImportDatabaseInput {
  fileName: string
  bytes: Uint8Array
  name?: string
  description?: string
}

export interface DatabaseActionResult {
  info: DatabaseInfo
  schema: DatabaseSchema
}

export interface DeleteDatabaseResult {
  activeDatabaseId: string | null
  schema: DatabaseSchema | null
}

export type DatabaseRestoreFailure =
  | 'missing-snapshot'
  | 'snapshot-read-failed'
  | 'corrupt-snapshot'
  | 'restore-failed'

export class DatabaseRestoreError extends Error {
  readonly failure: DatabaseRestoreFailure

  constructor(failure: DatabaseRestoreFailure, message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'DatabaseRestoreError'
    this.failure = failure
  }
}

export function getLiveDatabase(): SQLiteDatabase | null {
  return liveDatabase
}

export function getActiveDatabaseId(): string | null {
  return activeDatabaseId
}

export function getActiveDatabase(): DatabaseInfo | null {
  return databases.find((database) => database.id === activeDatabaseId) ?? null
}

export function getDatabases(): readonly DatabaseInfo[] {
  return databases
}

export async function initDatabaseManager(config?: SqlJsConfig): Promise<InitResult> {
  if (initPromise) return initPromise

  initPromise = (async (): Promise<InitResult> => {
    if (liveDatabase !== null && activeDatabaseId !== null) {
      const info = getActiveDatabase()
      return {
        schema: info ? getDatabaseSchema(liveDatabase, info.name) : null,
        activeDatabaseId,
        restored: true,
        databases: [...databases],
      }
    }

    databases = await loadDatabaseRecords()

    if (databases.length === 0) {
      const created = await createDatabase(
        {
          name: EXAMPLE_DATABASE_NAME,
          description: EXAMPLE_DATABASE_DESCRIPTION,
          template: 'example',
        },
        config,
      )
      return {
        schema: created.schema,
        activeDatabaseId: created.info.id,
        restored: false,
        databases: [...databases],
      }
    }

    const storedActiveId = await loadActiveDatabaseId()
    const active =
      databases.find((database) => database.id === storedActiveId) ??
      [...databases].sort((a, b) => b.updatedAt - a.updatedAt)[0]

    if (!active) {
      return {
        schema: null,
        activeDatabaseId: null,
        restored: true,
        databases: [...databases],
      }
    }

    const schema = await openDatabase(active.id, config)
    return {
      schema,
      activeDatabaseId: active.id,
      restored: true,
      databases: [...databases],
    }
  })()

  try {
    return await initPromise
  } finally {
    initPromise = null
  }
}

export async function openDatabase(
  id: string,
  config?: SqlJsConfig,
): Promise<DatabaseSchema> {
  const info = databases.find((database) => database.id === id)
  if (!info) {
    throw new Error('That database no longer exists.')
  }

  if (liveDatabase !== null && activeDatabaseId === id) {
    return getDatabaseSchema(liveDatabase, info.name)
  }

  let snapshot: Uint8Array | null
  try {
    snapshot = await loadDatabaseSnapshot(id)
  } catch (error) {
    throw new DatabaseRestoreError(
      'snapshot-read-failed',
      `Could not read the stored snapshot for “${info.name}”. The current database and stored data were not changed. Check browser storage and retry.`,
      error,
    )
  }

  if (snapshot === null || snapshot.byteLength === 0) {
    throw new DatabaseRestoreError(
      'missing-snapshot',
      `The stored snapshot for “${info.name}” is missing. No replacement database was created and no data was overwritten. Restore a valid backup or explicitly reset the database.`,
    )
  }

  await loadSqlJs(config)
  let next: SQLiteDatabase | null = null
  try {
    next = await SQLiteDatabase.create(config, snapshot)
    const integrity = next.queryOne('PRAGMA integrity_check')
    const verdict = String(integrity?.row[0] ?? '')
    if (verdict.toLowerCase() !== 'ok') {
      throw new Error(`SQLite integrity check failed: ${verdict || 'unknown error'}.`)
    }
    next.queryAll('SELECT name FROM sqlite_master LIMIT 1')
  } catch (error) {
    next?.close()
    throw new DatabaseRestoreError(
      'corrupt-snapshot',
      `The stored snapshot for “${info.name}” is corrupt or unreadable. It was not replaced and the current database was not changed. Restore a valid backup, then retry.`,
      error,
    )
  }

  let schema: DatabaseSchema
  try {
    schema = getDatabaseSchema(next, info.name)
  } catch (error) {
    next.close()
    throw new DatabaseRestoreError(
      'restore-failed',
      `The snapshot for “${info.name}” opened, but its schema could not be restored. Stored data was not changed; retry or restore a valid backup.`,
      error,
    )
  }

  liveDatabase?.close()
  liveDatabase = next
  activeDatabaseId = id
  await saveActiveDatabaseId(id)
  await syncRecordStats(info, schema, { touch: false })
  return schema
}

export async function createDatabase(
  input: CreateDatabaseInput,
  config?: SqlJsConfig,
): Promise<DatabaseActionResult> {
  const name = validateDatabaseName(input.name, databases)
  const setupSql =
    input.template === 'custom'
      ? (input.setupSql ?? '')
      : templateSetupSql(input.template)

  if (input.template === 'custom' && setupSql.trim() === '') {
    throw new Error('Enter the SQL used to initialise this database.')
  }

  const db = await SQLiteDatabase.create(config)
  try {
    if (setupSql.trim() !== '') {
      db.runRaw(setupSql)
    }
  } catch (error) {
    db.close()
    throw new Error(`The setup SQL could not be executed: ${errorMessage(error)}`)
  }

  const schema = getDatabaseSchema(db, name)
  const bytes = db.exportSnapshot()
  const now = Date.now()
  const info: DatabaseInfo = {
    id: newId(),
    name,
    description: (input.description ?? '').trim(),
    template: input.template,
    createdAt: now,
    updatedAt: now,
    ...getSchemaStats(schema),
    sizeBytes: bytes.byteLength,
  }
  if (input.template === 'custom') info.setupSql = setupSql

  await saveDatabaseRecord(info)
  await saveDatabaseSnapshot(bytes, info.id)

  databases = [info, ...databases]
  await activate(db, info.id)
  return { info, schema }
}

export async function importDatabase(
  input: ImportDatabaseInput,
  config?: SqlJsConfig,
): Promise<DatabaseActionResult> {
  const requestedName =
    input.name?.trim() || databaseNameFromFileName(input.fileName)
  const name = uniqueDatabaseName(
    validateDatabaseName(requestedName, databases, undefined, { allowDuplicate: true }),
    databases,
  )

  const isSqlite = hasSqliteHeader(input.bytes)
  const isSqlScript = !isSqlite && /\.sql$/i.test(input.fileName)

  let db: SQLiteDatabase
  let template: DatabaseTemplateId
  let setupSql: string | undefined

  if (isSqlite) {
    try {
      db = await SQLiteDatabase.create(config, input.bytes)
      const integrity = db.queryOne('PRAGMA integrity_check')
      const verdict = String(integrity?.row[0] ?? '')
      if (verdict.toLowerCase() !== 'ok') {
        db.close()
        throw new Error(`SQLite integrity check failed: ${verdict || 'unknown error'}.`)
      }
      db.queryAll('SELECT name FROM sqlite_master LIMIT 1')
    } catch (error) {
      throw new Error(
        `That file could not be opened as a SQLite database. ${errorMessage(error)}`,
      )
    }
    template = 'imported'
  } else if (isSqlScript) {
    const script = new TextDecoder().decode(input.bytes)
    if (script.trim() === '') {
      throw new Error('That SQL file is empty.')
    }
    db = await SQLiteDatabase.create(config)
    try {
      db.runRaw(script)
    } catch (error) {
      db.close()
      throw new Error(`The SQL script could not be executed: ${errorMessage(error)}`)
    }
    template = 'custom'
    setupSql = script
  } else {
    throw new Error(
      'Unsupported file. Import a SQLite database (.db, .sqlite, .sqlite3) or a .sql script.',
    )
  }

  const schema = getDatabaseSchema(db, name)
  const bytes = db.exportSnapshot()
  const now = Date.now()
  const info: DatabaseInfo = {
    id: newId(),
    name,
    description:
      input.description?.trim() || `Imported from ${input.fileName}`,
    template,
    createdAt: now,
    updatedAt: now,
    ...getSchemaStats(schema),
    sizeBytes: bytes.byteLength,
  }
  if (setupSql !== undefined) info.setupSql = setupSql

  await saveDatabaseRecord(info)
  await saveDatabaseSnapshot(bytes, info.id)

  databases = [info, ...databases]
  await activate(db, info.id)
  return { info, schema }
}

export async function renameDatabase(id: string, name: string): Promise<DatabaseInfo> {
  const info = requireDatabase(id)
  const nextName = validateDatabaseName(name, databases, id)
  const updated: DatabaseInfo = {
    ...info,
    name: nextName,
    updatedAt: Date.now(),
  }
  await saveDatabaseRecord(updated)
  replaceRecord(updated)
  return updated
}

export async function duplicateDatabase(
  id: string,
  name?: string,
): Promise<DatabaseInfo> {
  const source = requireDatabase(id)
  const requested = name?.trim() || `${source.name} copy`
  const duplicateName = uniqueDatabaseName(
    validateDatabaseName(requested, databases, undefined, { allowDuplicate: true }),
    databases,
  )

  const snapshot =
    id === activeDatabaseId && liveDatabase !== null
      ? liveDatabase.exportSnapshot()
      : await loadDatabaseSnapshot(id)

  if (!snapshot || snapshot.byteLength === 0) {
    throw new Error('Could not read that database to duplicate it.')
  }

  const now = Date.now()
  const copy: DatabaseInfo = {
    ...source,
    id: newId(),
    name: duplicateName,
    createdAt: now,
    updatedAt: now,
    sizeBytes: snapshot.byteLength,
  }

  await saveDatabaseRecord(copy)
  await saveDatabaseSnapshot(snapshot, copy.id)
  databases = [copy, ...databases]
  return copy
}

export async function deleteDatabase(id: string): Promise<DeleteDatabaseResult> {
  const info = requireDatabase(id)
  const wasActive = activeDatabaseId === id

  if (wasActive) {
    liveDatabase?.close()
    liveDatabase = null
    activeDatabaseId = null
  }

  await deleteDatabaseRecord(info.id)
  await deleteDatabaseSnapshot(info.id)
  databases = databases.filter((database) => database.id !== id)

  if (!wasActive) {
    const active = getActiveDatabase()
    return {
      activeDatabaseId,
      schema:
        liveDatabase !== null && active !== null
          ? getDatabaseSchema(liveDatabase, active.name)
          : null,
    }
  }

  if (databases.length === 0) {
    await saveActiveDatabaseId(null)
    return { activeDatabaseId: null, schema: null }
  }

  const next = [...databases].sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (!next) return { activeDatabaseId: null, schema: null }
  const schema = await openDatabase(next.id)
  return { activeDatabaseId: next.id, schema }
}

export async function resetDatabase(
  id: string = activeDatabaseId ?? '',
  config?: SqlJsConfig,
): Promise<DatabaseSchema> {
  const info = requireDatabase(id)
  const db = await SQLiteDatabase.create(config)
  const setup = templateSetupSql(
    info.template === 'imported' ? 'blank' : info.template,
    info.setupSql,
  )
  try {
    if (setup.trim() !== '') db.runRaw(setup)
  } catch (error) {
    db.close()
    throw new Error(`The database could not be reset: ${errorMessage(error)}`)
  }

  const schema = getDatabaseSchema(db, info.name)
  const bytes = db.exportSnapshot()

  await saveDatabaseRecord({
    ...info,
    updatedAt: Date.now(),
    ...getSchemaStats(schema),
    sizeBytes: bytes.byteLength,
  })
  await saveDatabaseSnapshot(bytes, info.id)

  const updated = databases.find((database) => database.id === info.id)
  if (updated) {
    replaceRecord({
      ...updated,
      updatedAt: Date.now(),
      ...getSchemaStats(schema),
      sizeBytes: bytes.byteLength,
    })
  }

  if (id === activeDatabaseId) {
    liveDatabase?.close()
    liveDatabase = db
    await saveActiveDatabaseId(id)
  } else {
    db.close()
  }
  return schema
}

export async function persistActiveDatabase(
  db: SQLiteDatabase | null = liveDatabase,
): Promise<boolean> {
  if (db === null || liveDatabase === null || db !== liveDatabase) return true
  const id = activeDatabaseId
  if (id === null) return true
  const info = databases.find((database) => database.id === id)
  if (!info) return true

  const schema = getDatabaseSchema(db, info.name)
  const bytes = db.exportSnapshot()
  const snapshotSaved = await saveDatabaseSnapshot(bytes, id)
  if (!snapshotSaved) return false
  return syncRecordStats(info, schema, { touch: true, bytes })
}

export async function exportDatabase(id: string = activeDatabaseId ?? ''): Promise<Uint8Array> {
  const info = requireDatabase(id)
  if (id === activeDatabaseId && liveDatabase !== null) {
    return liveDatabase.exportSnapshot()
  }
  const snapshot = await loadDatabaseSnapshot(info.id)
  if (!snapshot || snapshot.byteLength === 0) {
    throw new Error('That database has no stored snapshot to export.')
  }
  return snapshot
}

export async function exportDatabaseSql(
  id: string = activeDatabaseId ?? '',
  config?: SqlJsConfig,
): Promise<{ sql: string; fileName: string }> {
  const info = requireDatabase(id)
  let db: SQLiteDatabase
  let temporary = false

  if (id === activeDatabaseId && liveDatabase !== null) {
    db = liveDatabase
  } else {
    const snapshot = await loadDatabaseSnapshot(info.id)
    if (!snapshot || snapshot.byteLength === 0) {
      throw new Error('That database has no stored snapshot to export.')
    }
    db = await SQLiteDatabase.create(config, snapshot)
    temporary = true
  }

  try {
    const schema = getDatabaseSchema(db, info.name)
    const sql = buildSqlDump(db, schema, { databaseName: info.name })
    return { sql, fileName: `${safeFileName(info.name)}.sql` }
  } finally {
    if (temporary) db.close()
  }
}

export function validateDatabaseName(
  name: string,
  existing: readonly DatabaseInfo[] = databases,
  excludeId?: string,
  options: { allowDuplicate?: boolean } = {},
): string {
  const trimmed = name.trim()
  if (trimmed === '') {
    throw new Error('Give the database a name.')
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new Error(`Database names can be at most ${MAX_NAME_LENGTH} characters.`)
  }
  if (trimmed === '.' || trimmed === '..') {
    throw new Error('That name is reserved.')
  }
  if (UNSAFE_NAME_CHARACTERS.test(trimmed) || hasControlCharacter(trimmed)) {
    throw new Error('Database names cannot contain \\ / : * ? " < > | or control characters.')
  }

  if (!options.allowDuplicate) {
    const clash = existing.find(
      (database) =>
        database.id !== excludeId &&
        database.name.toLowerCase() === trimmed.toLowerCase(),
    )
    if (clash) {
      throw new Error(`A database named “${clash.name}” already exists.`)
    }
  }
  return trimmed
}

export function uniqueDatabaseName(
  base: string,
  existing: readonly DatabaseInfo[] = databases,
): string {
  const taken = new Set(existing.map((database) => database.name.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  let index = 2
  let candidate = `${base} (${index})`
  while (taken.has(candidate.toLowerCase())) {
    index += 1
    candidate = `${base} (${index})`
  }
  return candidate
}

export function databaseNameFromFileName(fileName: string): string {
  const base = stripUnsafeCharacters(fileName.replace(/\.[^.]+$/, ''), ' ')
  const cleaned = base.replace(/\s+/g, ' ').trim()
  return cleaned === '' ? 'Imported database' : cleaned
}

export function safeFileName(name: string): string {
  const cleaned = stripUnsafeCharacters(name, '-').trim()
  return cleaned === '' ? 'database' : cleaned
}

export function hasSqliteHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < SQLITE_HEADER.length) return false
  for (let index = 0; index < SQLITE_HEADER.length; index++) {
    if (bytes[index] !== SQLITE_HEADER.charCodeAt(index)) return false
  }
  return true
}

export function closeLiveDatabase(): void {
  liveDatabase?.close()
  liveDatabase = null
}

export function resetDatabaseManagerForTests(): void {
  liveDatabase?.close()
  liveDatabase = null
  activeDatabaseId = null
  databases = []
  initPromise = null
}

async function activate(db: SQLiteDatabase, id: string): Promise<void> {
  liveDatabase?.close()
  liveDatabase = db
  activeDatabaseId = id
  await saveActiveDatabaseId(id)
}

function replaceRecord(record: DatabaseInfo): void {
  const index = databases.findIndex((database) => database.id === record.id)
  if (index >= 0) {
    databases = databases.map((database) =>
      database.id === record.id ? record : database,
    )
  } else {
    databases = [record, ...databases]
  }
}

async function syncRecordStats(
  info: DatabaseInfo,
  schema: DatabaseSchema,
  options: { touch: boolean; bytes?: Uint8Array },
): Promise<boolean> {
  const sizeBytes = options.bytes?.byteLength ?? info.sizeBytes
  const updated: DatabaseInfo = {
    ...info,
    ...getSchemaStats(schema),
    sizeBytes,
    updatedAt: options.touch ? Date.now() : info.updatedAt,
  }
  replaceRecord(updated)
  return saveDatabaseRecord(updated)
}

function requireDatabase(id: string): DatabaseInfo {
  const info = databases.find((database) => database.id === id)
  if (!info) throw new Error('That database no longer exists.')
  return info
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `db-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
