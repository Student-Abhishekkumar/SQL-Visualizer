import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { DatabaseZap } from 'lucide-react'
import { ThemeProvider } from './providers/ThemeProvider'
import { ErrorState } from '../components/common/ErrorState'
import { AppLoadingScreen } from '../components/common/AppLoadingScreen'
import { CanvasLoadingMark } from '../components/common/CanvasLoadingMark'
import { HomePage } from '../components/home/HomePage'
import { WebsiteEntranceGate } from '../components/home/WebsiteEntranceGate'
import { useHashRoute } from './useHashRoute'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { useDatabaseStore } from '../store/databaseStore'
import { useHistoryStore } from '../store/historyStore'
import { browserSqlJsConfig } from '../services/database/wasmConfig'
import { loadSqlJs } from '../services/database/sqliteService'
import { preloadWorkspaceChunks } from './preload'

// Deep links into the workspace can start these downloads while React mounts.
// The homepage deliberately skips them: it must never pay for an engine or a
// shell the visitor may not open, and both loaders memoise their attempt so
// the boot path reuses it.
if (typeof window !== 'undefined' && window.location.hash.startsWith('#/app')) {
  void loadSqlJs(browserSqlJsConfig).catch(() => undefined)
  preloadWorkspaceChunks()
}

/**
 * The workspace shell is a separate chunk: the homepage only ships its own
 * code. Intent to enter (hover/focus on a workspace link) preloads it, so the
 * lazy boundary normally resolves from the module cache rather than the
 * network.
 */
const MainLayout = lazy(() =>
  import('../components/layout/MainLayout').then((module) => ({ default: module.MainLayout })),
)

/** Neutral full-bleed placeholder; `.lazy-fade` keeps it invisible for the
 *  common case where the chunk is already downloaded. */
function WorkspaceChunkFallback() {
  return (
    <div className="lazy-fade flex h-full w-full items-center justify-center bg-bg">
      <CanvasLoadingMark label="Opening workspace…" />
    </div>
  )
}

const EXIT_MS = 250

/**
 * Application root.
 *
 * Two presentations share one bundle:
 *  - `#/`   the public cinematic homepage (see HomePage)
 *  - `#/app` the real workspace, which keeps its branded startup loader,
 *            error state and everything the app already did.
 *
 * SQLite initialisation is intentionally deferred to the workspace route so
 * the homepage never waits on (or is coupled to) the database engine. The
 * homepage can warm the engine on intent so entering feels instant.
 *
 * When the engine becomes ready the workspace mounts immediately and the
 * living canvas plays a short (300ms) push-out above it with pointer events
 * disabled, so the cinematic canvas becomes the product without ever
 * delaying access.
 */
export function App() {
  const [route, navigate] = useHashRoute()
  const status = useDatabaseStore((state) => state.status)
  const initError = useDatabaseStore((state) => state.initError)
  const initialize = useDatabaseStore((state) => state.initialize)
  const reducedMotion = usePrefersReducedMotion()
  const bootedRef = useRef(false)
  const [seenStatus, setSeenStatus] = useState(status)
  const [exiting, setExiting] = useState(false)

  // Detect the transition into "ready" during render so the exit overlay is
  // present on the same commit that mounts the workspace (the loader keeps
  // the same tree position, so its animation never restarts).
  if (status !== seenStatus) {
    setSeenStatus(status)
    setExiting(status === 'ready' && route === 'app' && !reducedMotion)
  }

  useEffect(() => {
    if (!exiting) return
    const timer = window.setTimeout(() => setExiting(false), EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [exiting])

  const boot = useCallback(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    // Intent to enter: fetch the shell + editor while SQLite starts, so the
    // workspace usually mounts without a visible placeholder.
    preloadWorkspaceChunks()
    void initialize(browserSqlJsConfig)
    void useHistoryStore.getState().loadFromStorage()
  }, [initialize])

  useEffect(() => {
    if (route !== 'app') return
    // Navigation can begin while the homepage entrance still holds the intro
    // phase; once the workspace route is active the editor chunk must start
    // immediately rather than waiting for that handoff.
    preloadWorkspaceChunks()
    boot()
  }, [route, boot])

  return (
    <ThemeProvider>
      {route === 'home' ? (
        <WebsiteEntranceGate>
          <HomePage onEnter={() => navigate('app')} onWarm={boot} />
        </WebsiteEntranceGate>
      ) : status === 'error' ? (
        <div className="h-full bg-bg">
          <ErrorState
            icon={<DatabaseZap className="size-6" />}
            title="Failed to initialize the database"
            headingLevel={1}
            description={initError ?? 'The database engine could not be started.'}
            onRetry={() => {
              bootedRef.current = true
              void initialize(browserSqlJsConfig)
            }}
          />
        </div>
      ) : (
        <>
          {status === 'ready' && (
            <Suspense fallback={<WorkspaceChunkFallback />}>
              <MainLayout />
            </Suspense>
          )}
          {(status !== 'ready' || exiting) && (
            <AppLoadingScreen
              status={status === 'ready' ? 'initializing' : status}
              exiting={exiting}
            />
          )}
        </>
      )}
    </ThemeProvider>
  )
}
