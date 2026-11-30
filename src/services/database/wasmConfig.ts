import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import type { SqlJsConfig } from './databaseManager'

export const browserSqlJsConfig: SqlJsConfig = {
  locateFile: () => wasmUrl,
}
