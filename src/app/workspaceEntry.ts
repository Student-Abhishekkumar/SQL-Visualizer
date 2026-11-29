const KEY = 'sqlviz.workspace-entry'

/**
 * Remember that the workspace is being opened from the homepage.
 *
 * The workspace takes focus once when it mounts, so keyboard and screen
 * reader users land in the new view instead of on <body>. A direct load of
 * #/app must keep its natural focus (the skip link), hence a one-shot flag
 * rather than a mount heuristic.
 */
export function markWorkspaceEntry(): void {
  try {
    window.sessionStorage.setItem(KEY, '1')
  } catch {
    // Storage can be unavailable; the workspace still works without focus handoff.
  }
}

export function consumeWorkspaceEntry(): boolean {
  try {
    const pending = window.sessionStorage.getItem(KEY) === '1'
    if (pending) window.sessionStorage.removeItem(KEY)
    return pending
  } catch {
    return false
  }
}