import { useCallback } from 'react'
import { useDatabaseStore } from '../store/databaseStore'
import { useHistoryStore } from '../store/historyStore'
import type { QueryExecutionResult } from '../types/query'

export function useSQLExecution() {
  const isExecuting = useDatabaseStore((state) => state.isExecuting)
  const lastResult = useDatabaseStore((state) => state.lastResult)

  const execute = useCallback(async (sql: string): Promise<QueryExecutionResult> => {
    const result = await useDatabaseStore.getState().execute(sql)
    useHistoryStore.getState().recordExecution(result, result.databaseId)
    return result
  }, [])

  return { execute, isExecuting, lastResult }
}
