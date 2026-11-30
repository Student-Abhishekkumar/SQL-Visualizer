export interface ChunkFailure {
  readonly url: string | null
  readonly message: string
  readonly at: number
}

const PRELOAD_EVENT = 'vite:preloadError'

const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chromium
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS for/i, // Vite preload helper
  /ChunkLoadError/i, // older bundler output
]

const URL_PATTERN = /(?:https?:\/\/|\/)[^\s'")]+\.(?:m?js|css)(?:\?[^\s'")]*)?/i

let lastFailure: ChunkFailure | null = null
let installed = false

function messageOf(payload: unknown): string {
  if (payload instanceof Error) return payload.message
  if (typeof payload === 'string') return payload
  return 'Unknown chunk failure'
}

function urlFromMessage(message: string): string | null {
  return URL_PATTERN.exec(message)?.[0] ?? null
}

function resourceUrlOf(payload: unknown): string | null {
  if (typeof Event === 'undefined' || !(payload instanceof Event)) return null
  if (payload.type !== 'error') return null
  const target: unknown = payload.target
  if (typeof target !== 'object' || target === null) return null
  const source =
    (target as { src?: unknown }).src ?? (target as { href?: unknown }).href
  if (typeof source !== 'string' || !/\.(?:m?js|css)(?:\?|$)/i.test(source)) return null
  return source
}

export function chunkFailureMessage(payload: unknown): string {
  const resource = resourceUrlOf(payload)
  if (resource !== null) return `Failed to fetch dynamically imported module: ${resource}`
  return messageOf(payload)
}

export function recordChunkFailure(payload: unknown): ChunkFailure {
  const message = chunkFailureMessage(payload)
  lastFailure = { url: urlFromMessage(message), message, at: Date.now() }
  return lastFailure
}

export function getLastChunkFailure(): ChunkFailure | null {
  return lastFailure
}

export function isChunkLoadError(error: unknown): boolean {
  if (resourceUrlOf(error) !== null) return true
  const message = messageOf(error)
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

interface EventTargetLike {
  addEventListener(type: string, listener: (event: Event) => void): void
}

export function installChunkFailureListener(target: EventTargetLike = window): void {
  if (installed) return
  installed = true
  target.addEventListener(PRELOAD_EVENT, (event) => {
    const payload = (event as Event & { payload?: unknown }).payload
    const failure = recordChunkFailure(payload)
    if (import.meta.env.DEV) {
      console.warn(`[chunks] a lazy file failed to preload: ${failure.message}`)
    }
  })
  target.addEventListener('unhandledrejection', (event) => {
    const reason: unknown = (event as Event & { reason?: unknown }).reason
    if (!isChunkLoadError(reason)) return
    const failure = recordChunkFailure(reason)
    if (import.meta.env.DEV) {
      console.warn(`[chunks] an unhandled chunk rejection was handled: ${failure.message}`)
    }
    event.preventDefault()
  })
}

export function resetChunkFailureForTests(): void {
  lastFailure = null
  installed = false
}