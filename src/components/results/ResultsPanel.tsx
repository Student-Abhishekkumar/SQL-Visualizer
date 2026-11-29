import { lazy, Suspense, useId, useState } from 'react'
import { CircleAlert, Info, Table2 } from 'lucide-react'
import { Tabs } from '../common/Tabs'
import { ResultsTable } from './ResultsTable'
import { MessagesPanel } from './MessagesPanel'
import type { QueryExecutionResult } from '../../types/query'

/**
 * Query Information needs the SQL AST to list referenced tables, so it is
 * split out: the parser (~250 kB) then loads only when the user opens this
 * tab instead of on every app start.
 */
const QueryInfo = lazy(() =>
  import('./QueryInfo').then((module) => ({ default: module.QueryInfo })),
)

interface ResultsPanelProps {
  result: QueryExecutionResult | null
  isExecuting: boolean
}

const TAB_RESULTS = 'results'
const TAB_MESSAGES = 'messages'
const TAB_INFO = 'info'

/**
 * Output area: actual result grid, execution messages and metadata.
 * Switches to Messages automatically when a query fails, but a manual
 * selection always wins for the result it was made on.
 */
export function ResultsPanel({ result, isExecuting }: ResultsPanelProps) {
  // Tab choice is scoped to the result it was made on; when a new
  // result arrives the panel falls back to automatic selection.
  const [selection, setSelection] = useState<{
    result: QueryExecutionResult | null
    tab: string
  } | null>(null)
  const tabPrefix = useId()

  const autoTab = result ? (result.success ? TAB_RESULTS : TAB_MESSAGES) : TAB_RESULTS
  const activeTab = selection && selection.result === result ? selection.tab : autoTab

  // The primary statement whose result set is displayed.
  const primaryStatement = result?.statements.find(
    (statement) => statement.hasResultSet,
  ) ?? null

  const errorCount =
    result && !result.success ? 1 : 0

  return (
    <section className="glass-surface flex h-full min-h-0 flex-col overflow-hidden bg-surface">
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-border px-2 py-1.5">
        <Tabs
          active={activeTab}
          ariaLabel="Results views"
          idPrefix={tabPrefix}
          onChange={(tab) => setSelection({ result, tab })}
          tabs={[
            {
              id: TAB_RESULTS,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Table2 className="size-3.5" />
                  Results
                </span>
              ),
              badge:
                result?.success && result.rowCount > 0 ? (
                  <Badge>{result.rowCount}</Badge>
                ) : null,
            },
            {
              id: TAB_MESSAGES,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <CircleAlert className="size-3.5" />
                  Messages
                </span>
              ),
              badge: errorCount > 0 ? <Badge variant="error">{errorCount}</Badge> : null,
            },
            {
              id: TAB_INFO,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Info className="size-3.5" />
                  <span className="sm:hidden">Info</span>
                  <span className="hidden sm:inline">Query Information</span>
                </span>
              ),
            },
          ]}
        />
        <div className="hidden shrink-0 pl-1 text-[11px] text-text-muted sm:block">
          {isExecuting
            ? 'Executing…'
            : result
              ? result.success
                ? `${result.rowCount} row${result.rowCount === 1 ? '' : 's'} · ${formatDuration(result.executionTime)}`
                : `Failed after ${formatDuration(result.executionTime)}`
              : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab === TAB_RESULTS && (
          <div
            role="tabpanel"
            id={`${tabPrefix}-panel-${TAB_RESULTS}`}
            aria-labelledby={`${tabPrefix}-tab-${TAB_RESULTS}`}
            className="h-full min-h-0 overflow-y-auto"
          >
            <ResultsTable
              result={primaryStatement}
              executedWithoutResultSet={
                result?.success === true && primaryStatement === null
              }
            />
          </div>
        )}
        {activeTab === TAB_MESSAGES && (
          <div
            role="tabpanel"
            id={`${tabPrefix}-panel-${TAB_MESSAGES}`}
            aria-labelledby={`${tabPrefix}-tab-${TAB_MESSAGES}`}
            className="h-full min-h-0 overflow-y-auto"
          >
            <MessagesPanel result={result} />
          </div>
        )}
        {activeTab === TAB_INFO && (
          <div
            role="tabpanel"
            id={`${tabPrefix}-panel-${TAB_INFO}`}
            aria-labelledby={`${tabPrefix}-tab-${TAB_INFO}`}
            className="h-full min-h-0 overflow-y-auto"
          >
            <Suspense
              fallback={
                <div className="p-4 text-sm text-text-muted">Loading query information…</div>
              }
            >
              <QueryInfo result={result} />
            </Suspense>
          </div>
        )}
      </div>
    </section>
  )
}

function Badge({ children, variant }: { children: React.ReactNode; variant?: 'error' }) {
  return (
    <span
      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
        variant === 'error'
          ? 'bg-danger-soft text-danger'
          : 'bg-accent-soft text-accent'
      }`}
    >
      {children}
    </span>
  )
}

function formatDuration(ms: number): string {
  if (ms < 1) return `${(ms * 1000).toFixed(0)} µs`
  if (ms < 1000) return `${ms.toFixed(0)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}
