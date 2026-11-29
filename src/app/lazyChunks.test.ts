import { describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import { createLazySlice } from './lazyChunks'

const Loaded = (() => null) as ComponentType<Record<string, never>>

describe('createLazySlice', () => {
  it('imports once and keeps one identity while the chunk is available', () => {
    const loader = vi.fn(async () => ({ default: Loaded }))
    const slice = createLazySlice(loader)

    const first = slice.component()
    const second = slice.component()

    expect(first).toBe(second)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('replaces the rejected lazy identity with a fresh attempt on retry', async () => {
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<Record<string, never>> }>>()
      .mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'))
      .mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'))
      .mockResolvedValue({ default: Loaded })
    const slice = createLazySlice(loader)

    // First render consumes the first attempt; the retry below is a second one.
    const before = slice.component()
    await expect(slice.retry()).rejects.toThrow('Failed to fetch dynamically imported module')
    const afterFailure = slice.component()

    // A rejected React.lazy promise can never resolve again, so recovery must
    // hand back a different component, not the same one.
    expect(afterFailure).not.toBe(before)

    await expect(slice.retry()).resolves.toBeUndefined()
    const afterSuccess = slice.component()
    expect(afterSuccess).not.toBe(afterFailure)
    expect(loader).toHaveBeenCalledTimes(3)
  })

  it('starts a new import for every retry, never a cached rejected promise', async () => {
    const loader = vi
      .fn<() => Promise<{ default: ComponentType<Record<string, never>> }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: Loaded })
    const slice = createLazySlice(loader)

    await expect(slice.retry()).rejects.toThrow('offline')
    await expect(slice.retry()).rejects.toThrow('offline')
    await expect(slice.retry()).resolves.toBeUndefined()
    expect(loader).toHaveBeenCalledTimes(3)
  })

  it('invalidates only on retry, once per retry', async () => {
    const invalidate = vi.fn()
    const loader = vi.fn(async () => ({ default: Loaded }))
    const slice = createLazySlice(loader, invalidate)

    slice.component()
    slice.component()
    expect(invalidate).not.toHaveBeenCalled()

    await slice.retry()
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(loader).toHaveBeenCalledTimes(2)
  })
})