import { useCallback, useEffect, useRef, useState } from 'react'
import { DatabaseZap } from 'lucide-react'
import { ThemeProvider } from './providers/ThemeProvider'
import { ErrorState } from '../components/common/ErrorState'
import { AppLoadingScreen } from '../components/common/AppLoadingScreen'
import { HomePage } from '../components/home/HomePage'
import { WebsiteEntranceGate } from '../components/home/WebsiteEntranceGate'
import { HomeErrorBoundary } from '../components/home/HomeErrorBoundary'
import { useHashRoute } from './useHashRoute'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { useDatabaseStore } from '../store/databaseStore'
import { useHistoryStore } from '../store/historyStore'
import { browserSqlJsConfig } from '../services/database/wasmConfig'
import { loadSqlJs } from '../services/database/sqliteService'
import { preloadWorkspaceChunks } from './preload'
import { WorkspaceShell } from './WorkspaceShell'
import { installChunkFailureListener } from './chunkFailure'

if (typeof window !== 'undefined') {
  installChunkFailureListener()
  if (window.location.hash.startsWith('#/app')) {
    void loadSqlJs(browserSqlJsConfig).catch(() => undefined)
    preloadWorkspaceChunks()
  }
}

const EXIT_MS = 250

export function App() {
  const [route, navigate] = useHashRoute()
  const status = useDatabaseStore((state) => state.status)
  const initError = useDatabaseStore((state) => state.initError)
  const initialize = useDatabaseStore((state) => state.initialize)
  const reducedMotion = usePrefersReducedMotion()
  const bootedRef = useRef(false)
  const [seenStatus, setSeenStatus] = useState(status)
  const [exiting, setExiting] = useState(false)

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
    preloadWorkspaceChunks()
    void initialize(browserSqlJsConfig)
    void useHistoryStore.getState().loadFromStorage()
  }, [initialize])

  useEffect(() => {
    if (route !== 'app') return
    preloadWorkspaceChunks()
    boot()
  }, [route, boot])

  return (
    <ThemeProvider>
      {route === 'home' ? (
        <HomeErrorBoundary>
          <WebsiteEntranceGate>
            <HomePage onEnter={() => navigate('app')} onWarm={boot} />
          </WebsiteEntranceGate>
        </HomeErrorBoundary>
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
          {status === 'ready' && <WorkspaceShell onExit={() => navigate('home')} />}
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
