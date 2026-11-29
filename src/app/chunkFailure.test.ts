import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getLastChunkFailure,
  installChunkFailureListener,
  isChunkLoadError,
  recordChunkFailure,
  resetChunkFailureForTests,
} from './chunkFailure'

afterEach(() => {
  resetChunkFailureForTests()
  vi.restoreAllMocks()
})

describe('isChunkLoadError', () => {
  it('recognises the browser messages for an unreachable dynamic import', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /a.js'))).toBe(true)
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true)
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/Editor.css'))).toBe(true)
    expect(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed'))).toBe(true)
  })

  it('classifies the preload helper rethrowing a failed resource event', () => {
    const event = new Event('error')
    Object.defineProperty(event, 'target', { value: { href: '/assets/VisualizationWorkspace-abc.css' } })

    expect(isChunkLoadError(event)).toBe(true)
    expect(recordChunkFailure(event).url).toBe('/assets/VisualizationWorkspace-abc.css')
  })

  it('does not classify ordinary application errors as download failures', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError(new SyntaxError('Unexpected token'))).toBe(false)
    expect(isChunkLoadError('boom')).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
  })
})

describe('chunk failure listener', () => {
  it('records the failing file without swallowing the error', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const target = new EventTarget()
    installChunkFailureListener(target)

    // Vite dispatches a cancelable event and rethrows unless it is prevented;
    // the import must still reject, so the event stays unprevented.
    const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), {
      payload: new Error(
        'Failed to fetch dynamically imported module: https://example.com/assets/MainLayout-abc.js',
      ),
    })
    target.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(getLastChunkFailure()?.url).toBe('https://example.com/assets/MainLayout-abc.js')
    expect(getLastChunkFailure()?.message).toContain('dynamically imported module')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('installs exactly one handler no matter how often it is called', () => {
    const types: string[] = []
    const target = {
      addEventListener(type: string) {
        types.push(type)
      },
    }
    installChunkFailureListener(target)
    installChunkFailureListener(target)
    expect(types).toEqual(['vite:preloadError', 'unhandledrejection'])
  })

  it('cancels an unhandled chunk rejection the boundary already explains', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const target = new EventTarget()
    installChunkFailureListener(target)

    const event = Object.assign(new Event('unhandledrejection', { cancelable: true }), {
      reason: new TypeError('Failed to fetch dynamically imported module: /assets/sql-abc.js'),
    })
    target.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(getLastChunkFailure()?.url).toBe('/assets/sql-abc.js')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('leaves unrelated unhandled rejections untouched', () => {
    const target = new EventTarget()
    installChunkFailureListener(target)

    const event = Object.assign(new Event('unhandledrejection', { cancelable: true }), {
      reason: new Error('the query executor failed'),
    })
    target.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(getLastChunkFailure()).toBeNull()
  })

  it('records a stylesheet preload failure for the recovery text', () => {
    const failure = recordChunkFailure(new Error('Unable to preload CSS for /assets/SQLEditorSurface-d.css'))
    expect(failure.url).toBe('/assets/SQLEditorSurface-d.css')
    expect(isChunkLoadError(new Error(failure.message))).toBe(true)
  })
})