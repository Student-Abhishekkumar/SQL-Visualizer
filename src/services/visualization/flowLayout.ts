export interface FlowLayoutBox {
  id: string
  x: number
  y: number
  width: number
  height: number
  column: number
  manual?: boolean
}

export interface FlowLayoutOptions {
  pinnedId: string
  gapX?: number
  gapY?: number
  maxPasses?: number
}

export const FLOW_LAYOUT_GAP_X = 24
export const FLOW_LAYOUT_GAP_Y = 12

const BOUNDS_PADDING = 48
const FLOW_WIDTH_PADDING = 28

export function flowBoxesOverlap(
  a: Pick<FlowLayoutBox, 'x' | 'y' | 'width' | 'height'>,
  b: Pick<FlowLayoutBox, 'x' | 'y' | 'width' | 'height'>,
  gapX: number = FLOW_LAYOUT_GAP_X,
  gapY: number = FLOW_LAYOUT_GAP_Y,
): boolean {
  return (
    a.x < b.x + b.width + gapX &&
    a.x + a.width + gapX > b.x &&
    a.y < b.y + b.height + gapY &&
    a.y + a.height + gapY > b.y
  )
}

interface AxisCandidate {
  axis: 'x' | 'y'
  delta: number
  preferred: boolean
  horizontal: boolean
}

function separateBoxes(
  mover: FlowLayoutBox,
  moverPos: { x: number; y: number },
  other: FlowLayoutBox,
  otherPos: { x: number; y: number },
  gapX: number,
  gapY: number,
): { x: number; y: number } {
  const sameColumn = Math.abs(mover.column - other.column) < 0.5
  const moverCenterX = moverPos.x + mover.width / 2
  const moverCenterY = moverPos.y + mover.height / 2
  const otherCenterX = otherPos.x + other.width / 2
  const otherCenterY = otherPos.y + other.height / 2

  const down = otherPos.y + other.height + gapY - moverPos.y
  const up = moverPos.y + mover.height + gapY - otherPos.y
  const right = otherPos.x + other.width + gapX - moverPos.x
  const left = moverPos.x + mover.width + gapX - otherPos.x

  const candidates: AxisCandidate[] = [
    { axis: 'y', delta: down, preferred: moverCenterY >= otherCenterY, horizontal: false },
    { axis: 'y', delta: -up, preferred: moverCenterY < otherCenterY, horizontal: false },
  ]
  if (!sameColumn) {
    candidates.push(
      { axis: 'x', delta: right, preferred: moverCenterX >= otherCenterX, horizontal: true },
      { axis: 'x', delta: -left, preferred: moverCenterX < otherCenterX, horizontal: true },
    )
  }

  let best: { x: number; y: number; cost: number; clears: boolean } | null = null
  for (const candidate of candidates) {
    const x = candidate.axis === 'x' ? moverPos.x + candidate.delta : moverPos.x
    const y = candidate.axis === 'y' ? moverPos.y + candidate.delta : moverPos.y
    const clears = !flowBoxesOverlap(
      { x, y, width: mover.width, height: mover.height },
      { ...otherPos, width: other.width, height: other.height },
      gapX,
      gapY,
    )
    const distance = Math.hypot(x - moverPos.x, y - moverPos.y)
    const cost = distance * (candidate.horizontal ? 1.15 : 1) * (candidate.preferred ? 1 : 1.2)
    if (best === null || (clears && !best.clears) || (clears === best.clears && cost < best.cost)) {
      best = { x, y, cost, clears }
    }
  }

  return best === null ? { x: moverPos.x, y: moverPos.y } : { x: best.x, y: best.y }
}

function chooseMover(
  a: FlowLayoutBox,
  b: FlowLayoutBox,
  pinnedId: string,
  dirty: ReadonlySet<string>,
): FlowLayoutBox {
  if (a.id === pinnedId) return b
  if (b.id === pinnedId) return a
  const aDirty = dirty.has(a.id)
  const bDirty = dirty.has(b.id)
  if (aDirty && !bDirty) return b
  if (bDirty && !aDirty) return a
  if (a.manual !== b.manual) return a.manual ? b : a
  return a.id < b.id ? b : a
}

export function resolveFlowLayout(
  boxes: readonly FlowLayoutBox[],
  options: FlowLayoutOptions,
): Map<string, { x: number; y: number }> {
  const gapX = options.gapX ?? FLOW_LAYOUT_GAP_X
  const gapY = options.gapY ?? FLOW_LAYOUT_GAP_Y
  const maxPasses = options.maxPasses ?? 24

  const positions = new Map<string, { x: number; y: number }>(
    boxes.map((box) => [box.id, { x: box.x, y: box.y }]),
  )
  if (!boxes.some((box) => box.id === options.pinnedId)) return positions

  const dirty = new Set<string>([options.pinnedId])
  const ordered = [...boxes].sort((a, b) => a.id.localeCompare(b.id))

  for (let pass = 0; pass < maxPasses; pass += 1) {
    let moved = false
    for (let i = 0; i < ordered.length; i += 1) {
      const a = ordered[i]
      if (a === undefined) continue
      for (let j = i + 1; j < ordered.length; j += 1) {
        const b = ordered[j]
        if (b === undefined) continue
        if (!dirty.has(a.id) && !dirty.has(b.id)) continue
        const aPos = positions.get(a.id)
        const bPos = positions.get(b.id)
        if (aPos === undefined || bPos === undefined) continue
        if (
          !flowBoxesOverlap(
            { ...aPos, width: a.width, height: a.height },
            { ...bPos, width: b.width, height: b.height },
            gapX,
            gapY,
          )
        ) {
          continue
        }
        const mover = chooseMover(a, b, options.pinnedId, dirty)
        const other = mover.id === a.id ? b : a
        const moverPos = positions.get(mover.id)
        const otherPos = positions.get(other.id)
        if (moverPos === undefined || otherPos === undefined) continue
        positions.set(
          mover.id,
          separateBoxes(mover, moverPos, other, otherPos, gapX, gapY),
        )
        dirty.add(mover.id)
        dirty.add(other.id)
        moved = true
      }
    }
    if (!moved) break
  }

  return positions
}

export interface FlowFitBounds {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export function measureFlowFitBounds(
  boxes: readonly FlowLayoutExtentBox[],
): FlowFitBounds | null {
  if (boxes.length === 0) return null
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const box of boxes) {
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  return { left, top, right, bottom, width: right - left, height: bottom - top }
}

export interface FlowFitViewport {
  width: number
  height: number
  padding: number
  minZoom: number
  maxZoom: number
  clearance?: number
}

export const FLOW_FIT_CLEARANCE = 36

export const INITIAL_FIT_MIN_ZOOM = 0.5

const WIDTH_FIT_TOP = 16

export function fitFlowLayout(
  boxes: readonly FlowLayoutExtentBox[],
  viewport: FlowFitViewport,
): { zoom: number; panX: number; panY: number } | null {
  const bounds = measureFlowFitBounds(boxes)
  if (bounds === null) return null
  const clearance = viewport.clearance ?? 0
  const contentWidth = bounds.width + clearance * 2
  const contentHeight = bounds.height + clearance * 2
  const left = bounds.left - clearance
  const top = bounds.top - clearance
  const availableWidth = Math.max(1, viewport.width - viewport.padding * 2)
  const availableHeight = Math.max(1, viewport.height - viewport.padding * 2)
  const scale = Math.min(
    availableWidth / Math.max(contentWidth, 1),
    availableHeight / Math.max(contentHeight, 1),
  )
  const zoom = Math.min(viewport.maxZoom, Math.max(viewport.minZoom, scale))
  return {
    zoom,
    panX: (viewport.width - contentWidth * zoom) / 2 - left * zoom,
    panY: (viewport.height - contentHeight * zoom) / 2 - top * zoom,
  }
}

export function fitFlowLayoutWidth(
  boxes: readonly FlowLayoutExtentBox[],
  viewport: FlowFitViewport,
): { zoom: number; panX: number; panY: number } | null {
  const bounds = measureFlowFitBounds(boxes)
  if (bounds === null) return null
  const clearance = viewport.clearance ?? 0
  const left = bounds.left - clearance
  const contentWidth = bounds.width + clearance * 2
  const availableWidth = Math.max(1, viewport.width - viewport.padding * 2)
  const scale = availableWidth / Math.max(contentWidth, 1)
  const zoom = Math.min(viewport.maxZoom, Math.max(viewport.minZoom, Math.min(scale, 1)))
  const scaledWidth = contentWidth * zoom
  const panX =
    scaledWidth <= availableWidth
      ? (viewport.width - scaledWidth) / 2 - left * zoom
      : viewport.padding - bounds.left * zoom
  return {
    zoom,
    panX,
    panY: WIDTH_FIT_TOP - (bounds.top - clearance) * zoom,
  }
}

export function initialFlowLayout(
  boxes: readonly FlowLayoutExtentBox[],
  viewport: FlowFitViewport,
  options: { minReadableZoom?: number } = {},
): { zoom: number; panX: number; panY: number } | null {
  const readable = fitFlowLayout(boxes, {
    ...viewport,
    maxZoom: Math.min(viewport.maxZoom, 1),
  })
  if (readable !== null && readable.zoom >= INITIAL_FIT_MIN_ZOOM) return readable
  const floor = options.minReadableZoom ?? viewport.minZoom
  return fitFlowLayoutWidth(boxes, {
    ...viewport,
    minZoom: Math.max(viewport.minZoom, floor),
  })
}

export interface FlowLayoutExtentBox {
  x: number
  y: number
  width: number
  height: number
  side?: boolean
}

export interface FlowLayoutBounds {
  width: number
  height: number
  flowWidth: number
}

export function measureFlowLayout(
  boxes: readonly FlowLayoutExtentBox[],
  minimum?: FlowLayoutBounds,
): FlowLayoutBounds {
  let width = minimum?.width ?? 0
  let height = minimum?.height ?? 0
  let flowWidth = minimum?.flowWidth ?? 0
  for (const box of boxes) {
    width = Math.max(width, box.x + box.width + BOUNDS_PADDING)
    height = Math.max(height, box.y + box.height + BOUNDS_PADDING)
    flowWidth = Math.max(flowWidth, box.x + box.width + FLOW_WIDTH_PADDING)
  }
  return {
    width,
    height,
    flowWidth: Math.min(width, flowWidth),
  }
}
