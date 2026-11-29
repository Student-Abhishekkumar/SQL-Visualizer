/**
 * Chunk download diagnostics.
 *
 * Vite dispatches `vite:preloadError` when a file needed by a dynamic import
 * (a stylesheet, for example) fails to preload, and its helper rethrows the
 * error afterwards unless the event is prevented. Preventing it there would
 * leave the import resolving with `undefined`, so that event is only recorded:
 * the rejection still reaches the lazy boundary, which owns the recovery UI.
 *
 * Vite's helper also preloads siblings through promises nobody awaits, which
 * instead surface as an `unhandledrejection`. Those are cancelled here for
 * chunk failures only, because the boundary already explains the failure in
 * the interface; an ordinary application rejection is left untouched. No
 * handler ever reloads the page.
 */

export interface ChunkFailure {
  /** File named in the failure message, when the browser includes one. */
  readonly url: string | null
  readonly message: string
  readonly at: number
}

const PRELOAD_EVENT = 'vite:preloadError'

/** Messages browsers use when a dynamic import cannot be downloaded. */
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

/**
 * Some failures arrive as the error `Event` of the stylesheet or module
 * preload link rather than as an Error. The event itself names the file.
 */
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

/** Download-specific wording, so the recovery card can offer the right advice. */
export function chunkFailureMessage(payload: unknown): string {
  const resource = resourceUrlOf(payload)
  if (resource !== null) return `Failed to fetch dynamically imported module: ${resource}`
  return messageOf(payload)
}

/** Remember a failed download. Exposed for the Vite event and for tests. */
export function recordChunkFailure(payload: unknown): ChunkFailure {
  const message = chunkFailureMessage(payload)
  lastFailure = { url: urlFromMessage(message), message, at: Date.now() }
  return lastFailure
}

/** Last recorded download failure, or null while everything loaded. */
export function getLastChunkFailure(): ChunkFailure | null {
  return lastFailure
}

/**
 * True when the error describes a download that never completed. Ordinary
 * application errors (a bug in a component, a bad query) do not match, so
 * recovery never presents them as network or version problems.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (resourceUrlOf(error) !== null) return true
  const message = messageOf(error)
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))
}

interface EventTargetLike {
  addEventListener(type: string, listener: (event: Event) => void): void
}

/**
 * Record Vite preload failures without intercepting them. The import promise
 * still rejects, so the boundary that owns the chunk decides how to recover;
 * a second call is a no-op, so the handler is never installed twice.
 */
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

/** Test seam: forget the recorded failure and the installed listener. */
export function resetChunkFailureForTests(): void {
  lastFailure = null
  installed = false
}