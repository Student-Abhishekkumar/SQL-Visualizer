import { describe, expect, it, vi } from 'vitest'
import {
  forgetEditorPreload,
  forgetWorkspacePreload,
  preloadOnce,
  resetWorkspacePreloads,
  type ChunkPreload,
} from './preload'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('preloadOnce', () => {
  it('starts a single download per slot and reuses it for later intent', async () => {
    const slot: ChunkPreload = { promise: null }
    const load = vi.fn(async () => 'chunk')

    preloadOnce(slot, load)
    preloadOnce(slot, load)
    preloadOnce(slot, load)

    expect(load).toHaveBeenCalledTimes(1)
    await expect(slot.promise).resolves.toBe('chunk')
  })

  it('releases a failed download so a later mount can retry', async () => {
    const slot: ChunkPreload = { promise: null }
    const failing = vi.fn(async () => {
      throw new Error('offline')
    })

    preloadOnce(slot, failing)
    await expect(slot.promise).rejects.toThrow('offline')
    await tick()
    expect(slot.promise).toBeNull()

    const retry = vi.fn(async () => 'chunk')
    preloadOnce(slot, retry)
    await expect(slot.promise).resolves.toBe('chunk')
    expect(failing).toHaveBeenCalledTimes(1)
  })
})

describe('preload invalidation', () => {
  it('clears a settled slot so the next intent starts a new attempt', async () => {
    const slot: ChunkPreload = { promise: null }
    const load = vi.fn(async () => 'shell')

    preloadOnce(slot, load)
    await expect(slot.promise).resolves.toBe('shell')

    // What forgetWorkspacePreload()/forgetEditorPreload() do to their slot;
    // a chunk already in the module map is not downloaded again.
    slot.promise = null
    preloadOnce(slot, load)

    expect(load).toHaveBeenCalledTimes(2)
    await expect(slot.promise).resolves.toBe('shell')
  })

  it('exposes idempotent helpers that are safe before any preload', () => {
    expect(() => {
      forgetWorkspacePreload()
      forgetEditorPreload()
      resetWorkspacePreloads()
      forgetWorkspacePreload()
    }).not.toThrow()
  })
})