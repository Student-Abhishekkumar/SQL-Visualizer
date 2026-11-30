import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { releaseHomeIntro } from './homeIntro'
import { WebsiteEntrance } from './WebsiteEntrance'

const STORAGE_KEY = 'sqlviz.website-entrance.seen.v1'
export const ENTRANCE_DURATION_MS = 3000

function hasSeenEntrance(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function rememberEntrance(): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, '1')
  } catch {
  }
}

export function WebsiteEntranceGate({ children }: { children: ReactNode }) {
  const reducedMotion = usePrefersReducedMotion()
  const [playing, setPlaying] = useState(() => {
    if (typeof window === 'undefined') return false
    if (reducedMotion) return false
    return !hasSeenEntrance()
  })
  const [fading, setFading] = useState(false)

  useLayoutEffect(() => {
    if (!playing) releaseHomeIntro()
  }, [playing])

  useEffect(() => {
    if (!playing) return
    rememberEntrance()

    let fadeTimer: number | undefined
    let exitTimer: number | undefined
    let fadeRemaining = 2700
    let exitRemaining = ENTRANCE_DURATION_MS
    let startedAt = performance.now()
    let hidden = document.hidden

    const clearTimers = () => {
      if (fadeTimer !== undefined) window.clearTimeout(fadeTimer)
      if (exitTimer !== undefined) window.clearTimeout(exitTimer)
      fadeTimer = undefined
      exitTimer = undefined
    }

    const schedule = () => {
      clearTimers()
      if (hidden) return
      startedAt = performance.now()
      fadeTimer = window.setTimeout(() => {
        setFading(true)
      }, fadeRemaining)
      exitTimer = window.setTimeout(() => {
        setPlaying(false)
        releaseHomeIntro()
      }, exitRemaining)
    }

    const onVisibilityChange = () => {
      if (document.hidden === hidden) return
      if (document.hidden) {
        const elapsed = performance.now() - startedAt
        fadeRemaining = Math.max(0, fadeRemaining - elapsed)
        exitRemaining = Math.max(0, exitRemaining - elapsed)
        hidden = true
        clearTimers()
        return
      }
      hidden = false
      schedule()
    }

    schedule()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      clearTimers()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [playing])

  return (
    <>
      {children}
      {playing ? <WebsiteEntrance exiting={fading} /> : null}
    </>
  )
}