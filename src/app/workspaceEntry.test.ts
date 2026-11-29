// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { consumeWorkspaceEntry, markWorkspaceEntry } from './workspaceEntry'

describe('workspace entry focus handoff', () => {
  afterEach(() => {
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('hands focus over exactly once', () => {
    expect(consumeWorkspaceEntry()).toBe(false)
    markWorkspaceEntry()
    expect(consumeWorkspaceEntry()).toBe(true)
    expect(consumeWorkspaceEntry()).toBe(false)
  })

  it('survives storage being unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    expect(() => markWorkspaceEntry()).not.toThrow()
    vi.restoreAllMocks()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled')
    })
    expect(consumeWorkspaceEntry()).toBe(false)
  })
})