import { useSyncExternalStore } from 'react'

export type HomeIntroPhase = 'pending' | 'released' | 'played'

let phase: HomeIntroPhase = 'pending'
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function getHomeIntroPhase(): HomeIntroPhase {
  return phase
}

export function subscribeHomeIntro(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function releaseHomeIntro(): void {
  if (phase !== 'pending') return
  phase = 'released'
  emit()
}

export function finishHomeIntro(): void {
  if (phase !== 'released') return
  phase = 'played'
  emit()
}

export function resetHomeIntro(): void {
  if (phase === 'pending') return
  phase = 'pending'
  emit()
}

export function useHomeIntroPhase(): HomeIntroPhase {
  return useSyncExternalStore(subscribeHomeIntro, getHomeIntroPhase, () => 'played' as const)
}
