import { useCallback, useEffect, useState } from 'react'

export type AppRoute = 'home' | 'app'

function routeFromHash(hash: string): AppRoute | null {
  if (hash === '#/app') return 'app'
  if (hash === '' || hash === '#' || hash === '#/') return 'home'
  return null
}

function currentRoute(): AppRoute {
  return routeFromHash(window.location.hash) ?? 'home'
}

export function useHashRoute(): [AppRoute, (route: AppRoute) => void] {
  const [route, setRoute] = useState<AppRoute>(currentRoute)

  useEffect(() => {
    const onHashChange = () => {
      const next = routeFromHash(window.location.hash)
      if (next !== null) setRoute(next)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const navigate = useCallback((next: AppRoute) => {
    const target = next === 'app' ? '#/app' : '#/'
    if (window.location.hash === target) {
      setRoute(next)
      return
    }
    window.location.hash = target
  }, [])

  return [route, navigate]
}