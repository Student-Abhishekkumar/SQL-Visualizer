import { useEffect } from 'react'
import { useUIStore } from '../../store/uiStore'
import { themeMode } from '../../theme/themes'

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useUIStore((state) => state.theme)
  const reducedEffects = useUIStore((state) => state.reducedEffects)
  const mode = themeMode(theme)

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.classList.toggle('dark', mode === 'dark')
    root.style.colorScheme = mode
    root.classList.toggle('reduce-effects', reducedEffects)
    root.querySelectorAll<HTMLElement>('#boot-splash').forEach((splash) => {
      splash.dataset.theme = mode
    })
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (themeColor !== null) {
      const background = getComputedStyle(root).getPropertyValue('--bg').trim()
      if (background !== '') themeColor.content = background
    }
  }, [theme, mode, reducedEffects])

  return <>{children}</>
}