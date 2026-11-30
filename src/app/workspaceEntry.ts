const KEY = 'sqlviz.workspace-entry'

export function markWorkspaceEntry(): void {
  try {
    window.sessionStorage.setItem(KEY, '1')
  } catch {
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