import { describe, expect, it, vi } from 'vitest'
import { preloadOnce, type ChunkPreload } from './preload'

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