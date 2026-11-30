import type { FlowGraphNode, FlowSocket } from '../../types/flowGraph'

export interface FlowPoint {
  x: number
  y: number
}

export function nodeDisplayHeight(node: FlowGraphNode, expanded: boolean): number {
  return expanded && node.expandedHeight !== undefined ? node.expandedHeight : node.height
}

export function socketOffset(
  node: Pick<FlowGraphNode, 'width' | 'height'>,
  socket: FlowSocket,
  height: number = node.height,
): FlowPoint {
  switch (socket.side) {
    case 'top':
      return { x: socket.x, y: 0 }
    case 'bottom':
      return { x: socket.x, y: height }
    case 'left':
      return { x: 0, y: socket.y }
    case 'right':
      return { x: node.width, y: socket.y }
  }
}

export function socketPoint(
  node: FlowGraphNode,
  socket: FlowSocket,
  height: number = node.height,
): FlowPoint {
  const offset = socketOffset(node, socket, height)
  return { x: node.x + offset.x, y: node.y + offset.y }
}

export interface FlowPlacement {
  x?: number
  y: number
  height: number
}

function placementPoint(
  node: FlowGraphNode,
  socket: FlowSocket,
  placement?: FlowPlacement,
): FlowPoint {
  const offset = socketOffset(node, socket, placement?.height ?? node.height)
  return { x: (placement?.x ?? node.x) + offset.x, y: (placement?.y ?? node.y) + offset.y }
}

export function routeEdgeCurve(
  from: FlowGraphNode,
  fromSocketId: string,
  to: FlowGraphNode,
  toSocketId: string,
  placement?: { from?: FlowPlacement; to?: FlowPlacement },
): FlowPoint[] {
  const source = from.sockets.find((socket) => socket.id === fromSocketId)
  const target = to.sockets.find((socket) => socket.id === toSocketId)
  if (source === undefined || target === undefined) return []

  const a = placementPoint(from, source, placement?.from)
  const b = placementPoint(to, target, placement?.to)
  const dx = Math.abs(b.x - a.x)
  const dy = Math.abs(b.y - a.y)
  const horizontalHandle = Math.max(24, Math.min(140, dx * 0.55))
  const verticalHandle = Math.max(18, Math.min(120, dy * 0.55))
  const sourceHorizontal = source.side === 'right' || source.side === 'left'
  const targetHorizontal = target.side === 'right' || target.side === 'left'
  const sourceXSign = source.side === 'left' ? -1 : 1
  const targetXSign = target.side === 'left' ? -1 : 1

  let c1: FlowPoint
  let c2: FlowPoint
  if (sourceHorizontal && targetHorizontal) {
    c1 = { x: a.x + sourceXSign * horizontalHandle, y: a.y }
    c2 = { x: b.x + targetXSign * horizontalHandle, y: b.y }
  } else if (!sourceHorizontal && !targetHorizontal) {
    const sourceYSign = source.side === 'top' ? -1 : 1
    const targetYSign = target.side === 'top' ? -1 : 1
    c1 = { x: a.x, y: a.y + sourceYSign * verticalHandle }
    c2 = { x: b.x, y: b.y + targetYSign * verticalHandle }
  } else if (sourceHorizontal) {
    const targetYSign = target.side === 'top' ? -1 : 1
    c1 = { x: a.x + sourceXSign * horizontalHandle, y: a.y }
    c2 = { x: b.x, y: b.y + targetYSign * verticalHandle }
  } else {
    const sourceYSign = source.side === 'top' ? -1 : 1
    c1 = { x: a.x, y: a.y + sourceYSign * verticalHandle }
    c2 = { x: b.x + targetXSign * horizontalHandle, y: b.y }
  }

  return [a, c1, c2, b]
}

export function curveMidpoint(curve: FlowPoint[]): FlowPoint {
  if (curve.length < 4) return curve[0] ?? { x: 0, y: 0 }
  const [p0, p1, p2, p3] = curve
  if (p0 === undefined || p1 === undefined || p2 === undefined || p3 === undefined) {
    return { x: 0, y: 0 }
  }
  return {
    x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8,
    y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8,
  }
}

export function sampleCurve(curve: FlowPoint[], steps = 24): FlowPoint[] {
  const [p0, p1, p2, p3] = curve
  if (p0 === undefined || p1 === undefined || p2 === undefined || p3 === undefined) {
    return curve.length === 1 && p0 !== undefined ? [p0] : []
  }
  const points: FlowPoint[] = []
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    points.push({
      x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    })
  }
  return points
}

export function curvePath(curve: FlowPoint[]): string {
  if (curve.length < 4) return ''
  const [p0, p1, p2, p3] = curve
  if (p0 === undefined || p1 === undefined || p2 === undefined || p3 === undefined) return ''
  return `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`
}
