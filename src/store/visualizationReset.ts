type ResetHandler = () => void

let handler: ResetHandler | null = null

export function registerVisualizationReset(next: ResetHandler | null): void {
  handler = next
}

export function resetVisualizationForDatabaseSwitch(): void {
  handler?.()
}