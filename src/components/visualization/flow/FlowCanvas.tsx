import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Crosshair, Maximize2, Minus, Plus } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import type {
  FlowEdgeKind,
  FlowElementStatus,
  FlowGraph,
  FlowGraphEdge,
  FlowGraphNode,
} from '../../../types/flowGraph'
import {
  curveMidpoint,
  curvePath,
  nodeDisplayHeight,
  routeEdgeCurve,
  sampleCurve,
} from '../../../services/visualization/flowGeometry'
import {
  fitFlowLayout,
  fitFlowLayoutWidth,
  FLOW_FIT_CLEARANCE,
  initialFlowLayout,
  measureFlowLayout,
  resolveFlowLayout,
} from '../../../services/visualization/flowLayout'
import { traceUpstreamPath } from '../../../services/visualization/flowPath'
import { FlowNodeView } from './FlowNodeView'
import {
  accentColor,
  NODE_ACCENT_KEYS,
  stageAccentKey,
  type NodeAccentKey,
} from './nodeAccent'

const MIN_ZOOM = 0.22
const MAX_ZOOM = 2.2
const ZOOM_STEP = 1.2
const MOBILE_INITIAL_MIN_ZOOM = 0.62
const MOBILE_VIEWPORT_MAX = 640
const MOBILE_RESIZE_FLOOR_MAX = 480
const PACKETS_PER_EDGE = 3
const CLICK_MOVE_THRESHOLD = 5
const EMPTY_POSITIONS: ReadonlyMap<string, { x: number; y: number }> = new Map()
const EMPTY_IDS: ReadonlySet<string> = new Set()

function releasePointerCapture(element: HTMLElement, pointerId: number): void {
  try {
    if (element.releasePointerCapture === undefined) return
    if (
      element.hasPointerCapture === undefined ||
      element.hasPointerCapture(pointerId)
    ) {
      element.releasePointerCapture(pointerId)
    }
  } catch {
  }
}

interface NodePlacement {
  x: number
  y: number
  height: number
}

function computePlacements(
  graph: FlowGraph,
  positions: ReadonlyMap<string, { x: number; y: number }>,
  expandedNodeIds: ReadonlySet<string>,
): Map<string, NodePlacement> {
  const currentX = (node: FlowGraphNode): number =>
    positions.get(node.id)?.x ?? node.x
  const currentY = (node: FlowGraphNode): number =>
    positions.get(node.id)?.y ?? node.y
  const expanded = graph.nodes.filter(
    (node) => expandedNodeIds.has(node.id) && node.expandedHeight !== undefined,
  )
  const map = new Map<string, NodePlacement>()
  for (const node of graph.nodes) {
    let shift = 0
    for (const grown of expanded) {
      if (grown.id === node.id) continue
      if (
        Math.abs(currentX(node) - currentX(grown)) < 1 &&
        currentY(node) >= currentY(grown) + grown.height
      ) {
        shift += (grown.expandedHeight ?? grown.height) - grown.height
      }
    }
    map.set(node.id, {
      x: currentX(node),
      y: currentY(node) + shift,
      height: nodeDisplayHeight(node, expandedNodeIds.has(node.id)),
    })
  }
  return map
}

const EDGE_ACCENT: Record<FlowEdgeKind, NodeAccentKey | null> = {
  main: null,
  'join-input': 'join',
  cte: 'join',
  compound: 'distinct',
  rejected: 'rejected',
  'group-member': 'group',
  final: 'final',
}

function edgeAccent(edge: FlowGraphEdge): NodeAccentKey {
  return EDGE_ACCENT[edge.kind] ?? stageAccentKey(edge.stage)
}

function isDashedEdge(kind: FlowEdgeKind): boolean {
  return kind === 'rejected'
}

interface LegendChipProps {
  className: string
  label: string
}

function LegendChip({ className, label }: LegendChipProps) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[9.5px] text-text-muted">
      <span className={`size-2 rounded-full ${className}`} aria-hidden />
      {label}
    </span>
  )
}

interface FlowCanvasProps {
  graph: FlowGraph
  nodeStatuses: Record<string, FlowElementStatus>
  edgeStatuses: Record<string, FlowElementStatus>
  packetEdgeIds: string[]
  selectedNodeId: string | null
  following?: boolean
  focusStageKey?: string | null
  onSelectNode: (node: FlowGraphNode) => void
  onDeselectNode?: () => void
}

export function FlowCanvas({
  graph,
  nodeStatuses,
  edgeStatuses,
  packetEdgeIds,
  selectedNodeId,
  following = false,
  focusStageKey = null,
  onSelectNode,
  onDeselectNode,
}: FlowCanvasProps) {
  const reducedMotion = useReducedMotion()
  const containerRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const packetLayerRef = useRef<HTMLDivElement>(null)
  const zoomLabelRef = useRef<HTMLSpanElement>(null)
  const cameraRef = useRef({ x: 0, y: 0, zoom: 1 })
  const [zoom, setZoom] = useState(1)
  const [panning, setPanning] = useState(false)
  const [expandedNodeIds, setExpandedNodeIds] = useState<ReadonlySet<string>>(new Set())
  const [hoverState, setHoverState] = useState<{
    graph: FlowGraph | null
    id: string | null
  }>({ graph: null, id: null })
  const hoveredNodeId = hoverState.graph === graph ? hoverState.id : null
  const [placementState, setPlacementState] = useState<{
    graph: FlowGraph | null
    positions: ReadonlyMap<string, { x: number; y: number }>
  }>({ graph: null, positions: EMPTY_POSITIONS })
  const placementRef = useRef(placementState)
  const nodePositions =
    placementState.graph === graph ? placementState.positions : EMPTY_POSITIONS
  const [manualState, setManualState] = useState<{
    graph: FlowGraph | null
    ids: ReadonlySet<string>
  }>({ graph: null, ids: EMPTY_IDS })
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null)
  const nodeDragRef = useRef<{
    nodeId: string
    pointerId: number
    startX: number
    startY: number
    positionX: number
    positionY: number
    moved: boolean
  } | null>(null)
  const panRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    panX: number
    panY: number
  } | null>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const gestureRef = useRef<{
    startDistance: number
    startZoom: number
    anchorX: number
    anchorY: number
  } | null>(null)
  const gestureEndedRef = useRef(false)
  const panMovedRef = useRef(false)
  const suppressClickRef = useRef(false)
  const cameraIntentRef = useRef<'initial' | 'fit' | 'top' | 'manual'>('initial')
  const selectRef = useRef(onSelectNode)
  useEffect(() => {
    selectRef.current = onSelectNode
  }, [onSelectNode])
  const selectNode = useCallback((node: FlowGraphNode) => selectRef.current(node), [])
  const deselectRef = useRef(onDeselectNode)
  useEffect(() => {
    deselectRef.current = onDeselectNode
  }, [onDeselectNode])
  const deselectNode = useCallback(() => deselectRef.current?.(), [])
  const hoverNode = useCallback((nodeId: string | null) => {
    if (nodeDragRef.current !== null) return
    setHoverState({ graph, id: nodeId })
  }, [graph])

  const commitPositions = useCallback(
    (positions: ReadonlyMap<string, { x: number; y: number }>) => {
      const next = { graph, positions }
      placementRef.current = next
      setPlacementState(next)
    },
    [graph],
  )

  const moveNode = useCallback(
    (nodeId: string, x: number, y: number) => {
      const current = placementRef.current
      const base = current.graph === graph ? current.positions : EMPTY_POSITIONS
      const next = new Map(base)
      next.set(nodeId, { x, y })
      commitPositions(next)
    },
    [commitPositions, graph],
  )

  const clampZoom = useCallback(
    (value: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value)),
    [],
  )

  const paintCamera = useCallback(() => {
    const camera = cameraRef.current
    const world = worldRef.current
    if (world !== null) {
      world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`
      world.style.setProperty('--flow-zoom', String(camera.zoom))
    }
    const container = containerRef.current
    if (container !== null) {
      const step = Math.max(12, 24 * camera.zoom)
      container.style.backgroundSize = `${step}px ${step}px`
      container.style.backgroundPosition = `${camera.x}px ${camera.y}px`
    }
    const label = zoomLabelRef.current
    if (label !== null) label.textContent = `${Math.round(camera.zoom * 100)}%`
  }, [])

  const commitCamera = useCallback(() => {
    const camera = cameraRef.current
    setZoom((current) => (current === camera.zoom ? current : camera.zoom))
  }, [])

  useLayoutEffect(() => {
    paintCamera()
  })

  const moveCameraTo = useCallback(
    (x: number, y: number) => {
      const camera = cameraRef.current
      if (camera.x === x && camera.y === y) return
      cameraRef.current = { ...camera, x, y }
      paintCamera()
    },
    [paintCamera],
  )

  const placements = useMemo(
    () => computePlacements(graph, nodePositions, expandedNodeIds),
    [graph, nodePositions, expandedNodeIds],
  )

  const nodeBoxes = useMemo(
    () =>
      graph.nodes.map((node) => {
        const placement = placements.get(node.id)
        return {
          x: placement?.x ?? node.x,
          y: placement?.y ?? node.y,
          width: node.width,
          height: placement?.height ?? node.height,
          side: node.kind === 'branch' || node.kind === 'group',
        }
      }),
    [graph.nodes, placements],
  )
  const canvasBounds = useMemo(
    () => measureFlowLayout(nodeBoxes, graph.bounds),
    [graph.bounds, nodeBoxes],
  )

  const applyCamera = useCallback(
    (
      mode: 'initial' | 'fit' | 'top',
      options: { readableFloor?: boolean } = {},
    ) => {
      const container = containerRef.current
      if (container === null) return
      const { clientWidth, clientHeight } = container
      if (clientWidth === 0 || clientHeight === 0) return
      const viewport = {
        width: clientWidth,
        height: clientHeight,
        padding: 30,
        minZoom: MIN_ZOOM,
        maxZoom: MAX_ZOOM,
        clearance: FLOW_FIT_CLEARANCE,
      }
      const readableFloor =
        options.readableFloor === true && clientWidth < MOBILE_VIEWPORT_MAX
      const camera =
        mode === 'fit'
          ? fitFlowLayout(nodeBoxes, viewport)
          : mode === 'top'
            ? fitFlowLayoutWidth(nodeBoxes, viewport)
            : initialFlowLayout(nodeBoxes, viewport, {
                minReadableZoom: readableFloor ? MOBILE_INITIAL_MIN_ZOOM : viewport.minZoom,
              })
      if (camera === null) return
      cameraIntentRef.current = mode
      cameraRef.current = { x: camera.panX, y: camera.panY, zoom: camera.zoom }
      paintCamera()
      setZoom(camera.zoom)
    },
    [nodeBoxes, paintCamera],
  )

  const fitToScreen = useCallback(() => applyCamera('fit'), [applyCamera])

  const applyCameraRef = useRef(applyCamera)
  useEffect(() => {
    applyCameraRef.current = applyCamera
  }, [applyCamera])

  const fittedGraphRef = useRef<FlowGraph | null>(null)
  useEffect(() => {
    if (fittedGraphRef.current === graph) return
    const container = containerRef.current
    if (container === null || container.clientWidth === 0) return
    fittedGraphRef.current = graph
    applyCamera('initial', { readableFloor: true })
  })

  useEffect(() => {
    const container = containerRef.current
    if (container === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const intent = cameraIntentRef.current
      if (intent === 'manual') return
      const width = container.clientWidth
      const readableFloor = intent === 'initial' && width < MOBILE_RESIZE_FLOOR_MAX
      applyCameraRef.current(intent, { readableFloor })
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  const activeNodeKey = useMemo(
    () =>
      graph.nodes
        .filter((node) => nodeStatuses[node.id] === 'active')
        .map((node) => node.id)
        .join('|'),
    [graph.nodes, nodeStatuses],
  )
  useEffect(() => {
    if (!following || activeNodeKey === '' || draggingNodeId !== null) return
    const container = containerRef.current
    if (container === null || container.clientHeight === 0) return
    const ids = new Set(activeNodeKey.split('|'))
    const active = graph.nodes.find((node) => ids.has(node.id))
    if (active === undefined) return
    const placement = placements.get(active.id)
    if (placement === undefined) return
    const height = container.clientHeight
    const margin = Math.min(90, height * 0.22)
    const current = cameraRef.current
    const top = current.y + placement.y * zoom
    const bottom = current.y + (placement.y + placement.height) * zoom
    if (top >= margin && bottom <= height - margin) return
    cameraIntentRef.current = 'manual'
    moveCameraTo(
      current.x,
      top < margin
        ? margin - placement.y * zoom
        : height - margin - (placement.y + placement.height) * zoom,
    )
  }, [activeNodeKey, draggingNodeId, following, graph.nodes, moveCameraTo, placements, zoom])

  const finalCompleted = nodeStatuses['final'] === 'completed'
  const finalFocusedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!finalCompleted) {
      finalFocusedRef.current = null
      return
    }
    if (draggingNodeId !== null) return
    const key = `${graph.bounds.width}x${graph.bounds.height}`
    if (finalFocusedRef.current === key) return
    const container = containerRef.current
    if (container === null || container.clientHeight === 0) return
    const finalNode = graph.nodes.find((node) => node.id === 'final')
    if (finalNode === undefined) return
    const placement = placements.get(finalNode.id)
    if (placement === undefined) return
    finalFocusedRef.current = key
    const height = container.clientHeight
    const current = cameraRef.current
    const bottom = current.y + (placement.y + placement.height) * zoom
    if (bottom <= height - 20) return
    cameraIntentRef.current = 'manual'
    moveCameraTo(
      current.x,
      height - 20 - (placement.y + placement.height) * zoom,
    )
  }, [
    draggingNodeId,
    finalCompleted,
    graph.nodes,
    graph.bounds,
    moveCameraTo,
    placements,
    zoom,
  ])

  const focusRef = useRef<{ stage: string; zoom: number } | null>(null)
  useEffect(() => {
    if (focusStageKey === null) {
      focusRef.current = null
      return
    }
    if (focusRef.current?.stage === focusStageKey && focusRef.current.zoom === zoom) return
    const container = containerRef.current
    if (container === null || container.clientHeight === 0) return
    const target = graph.nodes.find(
      (node) => node.stageKey === focusStageKey && node.kind === 'operation',
    )
    if (target === undefined) return
    const placement = placements.get(target.id)
    if (placement === undefined) return
    focusRef.current = { stage: focusStageKey, zoom }
    const height = container.clientHeight
    const margin = Math.min(90, height * 0.22)
    const current = cameraRef.current
    const top = current.y + placement.y * zoom
    const bottom = current.y + (placement.y + placement.height) * zoom
    if (top >= margin && bottom <= height - margin) return
    cameraIntentRef.current = 'manual'
    moveCameraTo(
      current.x,
      top < margin
        ? margin - placement.y * zoom
        : height - margin - (placement.y + placement.height) * zoom,
    )
  }, [focusStageKey, graph.nodes, moveCameraTo, placements, zoom])

  const zoomAt = useCallback(
    (factor: number, anchor?: { x: number; y: number }) => {
      const container = containerRef.current
      const camera = cameraRef.current
      const previous = camera.zoom
      const next = clampZoom(previous * factor)
      let point = anchor
      if (point === undefined && container !== null) {
        const rect = container.getBoundingClientRect()
        point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      }
      cameraIntentRef.current = 'manual'
      if (point === undefined || container === null) {
        cameraRef.current = { ...camera, zoom: next }
        paintCamera()
        setZoom(next)
        return
      }
      const rect = container.getBoundingClientRect()
      const cx = point.x - rect.left
      const cy = point.y - rect.top
      const x = cx - ((cx - camera.x) / previous) * next
      const y = cy - ((cy - camera.y) / previous) * next
      cameraRef.current = { x, y, zoom: next }
      paintCamera()
      setZoom(next)
    },
    [clampZoom, paintCamera],
  )

  useEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const handleWheel = (event: WheelEvent): void => {
      if (event.deltaX === 0 && event.deltaY === 0) return
      if (nodeDragRef.current !== null || panRef.current !== null) {
        event.preventDefault()
        return
      }
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) {
        zoomAt(event.deltaY < 0 ? 1.12 : 1 / 1.12, {
          x: event.clientX,
          y: event.clientY,
        })
        return
      }
      const horizontal = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)
      if (horizontal) {
        const dx = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX
        const dy = event.shiftKey ? 0 : event.deltaY
        cameraIntentRef.current = 'manual'
        moveCameraTo(cameraRef.current.x - dx, cameraRef.current.y - dy)
        return
      }
      zoomAt(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, {
        x: event.clientX,
        y: event.clientY,
      })
    }
    container.addEventListener('wheel', handleWheel, { passive: false })
    return () => container.removeEventListener('wheel', handleWheel)
  }, [moveCameraTo, zoomAt])

  const readGesture = useCallback((): {
    distance: number
    midX: number
    midY: number
  } | null => {
    const [first, second] = [...pointersRef.current.values()]
    if (first === undefined || second === undefined) return null
    return {
      distance: Math.hypot(second.x - first.x, second.y - first.y),
      midX: (first.x + second.x) / 2,
      midY: (first.y + second.y) / 2,
    }
  }, [])

  const beginGesture = useCallback(() => {
    const gesture = readGesture()
    const container = containerRef.current
    if (gesture === null || container === null) return
    const rect = container.getBoundingClientRect()
    const camera = cameraRef.current
    gestureRef.current = {
      startDistance: Math.max(gesture.distance, 1),
      startZoom: camera.zoom,
      anchorX: (gesture.midX - rect.left - camera.x) / camera.zoom,
      anchorY: (gesture.midY - rect.top - camera.y) / camera.zoom,
    }
    nodeDragRef.current = null
    panRef.current = null
    panMovedRef.current = true
    gestureEndedRef.current = false
    setPanning(true)
    setDraggingNodeId(null)
  }, [readGesture])

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      suppressClickRef.current = false
      if (event.target instanceof Element && event.target.closest('button') !== null) {
        return
      }
      if (event.pointerType === 'touch') {
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
        event.currentTarget.setPointerCapture?.(event.pointerId)
        if (pointersRef.current.size >= 2) {
          if (gestureRef.current === null) beginGesture()
          return
        }
        gestureEndedRef.current = false
      }
      const nodeElement =
        event.target instanceof Element ? event.target.closest('.flow-node') : null
      if (nodeElement instanceof HTMLElement) {
        const nodeId = nodeElement.dataset.nodeId
        const node =
          nodeId === undefined
            ? undefined
            : graph.nodes.find((candidate) => candidate.id === nodeId)
        if (node !== undefined) {
          event.preventDefault()
          const placement = placementRef.current
          const stored =
            placement.graph === graph ? placement.positions.get(node.id) : undefined
          const position = stored ?? { x: node.x, y: node.y }
          nodeDragRef.current = {
            nodeId: node.id,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            positionX: position.x,
            positionY: position.y,
            moved: false,
          }
          setDraggingNodeId(node.id)
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }
        return
      }
      event.preventDefault()
      panMovedRef.current = false
      const camera = cameraRef.current
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        panX: camera.x,
        panY: camera.y,
      }
      setPanning(true)
      event.currentTarget.setPointerCapture?.(event.pointerId)
    },
    [beginGesture, graph],
  )

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (pointersRef.current.has(event.pointerId)) {
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
      if (gestureRef.current !== null) {
        const gesture = gestureRef.current
        const current = readGesture()
        const container = containerRef.current
        if (current === null || container === null) return
        const rect = container.getBoundingClientRect()
        const nextZoom = clampZoom(
          gesture.startZoom * (current.distance / gesture.startDistance),
        )
        cameraIntentRef.current = 'manual'
        cameraRef.current = {
          x: current.midX - rect.left - gesture.anchorX * nextZoom,
          y: current.midY - rect.top - gesture.anchorY * nextZoom,
          zoom: nextZoom,
        }
        paintCamera()
        return
      }
      if (gestureEndedRef.current && event.pointerType === 'touch') return
      const drag = nodeDragRef.current
      if (drag !== null) {
        if (drag.pointerId !== event.pointerId) return
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        if (!drag.moved) {
          if (Math.abs(dx) + Math.abs(dy) < CLICK_MOVE_THRESHOLD) return
          drag.moved = true
        }
        const scale = cameraRef.current.zoom
        moveNode(
          drag.nodeId,
          drag.positionX + dx / scale,
          drag.positionY + dy / scale,
        )
        return
      }
      const state = panRef.current
      if (state === null || state.pointerId !== event.pointerId) return
      const dx = event.clientX - state.startX
      const dy = event.clientY - state.startY
      if (!panMovedRef.current && Math.abs(dx) + Math.abs(dy) >= CLICK_MOVE_THRESHOLD) {
        panMovedRef.current = true
      }
      cameraIntentRef.current = 'manual'
      cameraRef.current = {
        x: state.panX + dx,
        y: state.panY + dy,
        zoom: cameraRef.current.zoom,
      }
      paintCamera()
    },
    [clampZoom, moveNode, paintCamera, readGesture],
  )

  const settleNodeDrag = useCallback(
    (draggedId: string) => {
      const current = placementRef.current
      const positions =
        current.graph === graph ? current.positions : EMPTY_POSITIONS
      const manual = manualState.graph === graph ? manualState.ids : EMPTY_IDS
      const livePlacements = computePlacements(graph, positions, expandedNodeIds)
      const offsets = new Map<string, { x: number; y: number }>()
      const boxes = graph.nodes.map((node) => {
        const user = positions.get(node.id) ?? { x: node.x, y: node.y }
        const placement =
          livePlacements.get(node.id) ?? { x: user.x, y: user.y, height: node.height }
        offsets.set(node.id, {
          x: placement.x - user.x,
          y: placement.y - user.y,
        })
        return {
          id: node.id,
          x: placement.x,
          y: placement.y,
          width: node.width,
          height: placement.height,
          column: node.x,
          manual: manual.has(node.id),
        }
      })
      const resolved = resolveFlowLayout(boxes, { pinnedId: draggedId })
      const next = new Map(positions)
      for (const [id, position] of resolved) {
        const offset = offsets.get(id) ?? { x: 0, y: 0 }
        next.set(id, { x: position.x - offset.x, y: position.y - offset.y })
      }
      commitPositions(next)
      setManualState((existing) => {
        const base = existing.graph === graph ? existing.ids : EMPTY_IDS
        if (base.has(draggedId)) {
          return existing.graph === graph ? existing : { graph, ids: base }
        }
        const ids = new Set(base)
        ids.add(draggedId)
        return { graph, ids }
      })
    },
    [commitPositions, expandedNodeIds, graph, manualState],
  )

  const stopInteraction = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const cancelled = event.type === 'pointercancel'
      pointersRef.current.delete(event.pointerId)

      if (gestureRef.current !== null) {
        gestureRef.current = null
        gestureEndedRef.current = pointersRef.current.size > 0
        if (!cancelled) suppressClickRef.current = true
        nodeDragRef.current = null
        panRef.current = null
        panMovedRef.current = true
        setPanning(false)
        setDraggingNodeId(null)
        commitCamera()
        releasePointerCapture(event.currentTarget, event.pointerId)
        return
      }
      if (gestureEndedRef.current && event.pointerType === 'touch') {
        if (pointersRef.current.size === 0) gestureEndedRef.current = false
        releasePointerCapture(event.currentTarget, event.pointerId)
        return
      }

      const drag = nodeDragRef.current
      if (drag !== null) {
        if (drag.moved) {
          settleNodeDrag(drag.nodeId)
        } else if (!cancelled) {
          const node = graph.nodes.find((candidate) => candidate.id === drag.nodeId)
          if (node !== undefined) selectNode(node)
        }
        if (!cancelled) suppressClickRef.current = true
      } else {
        const panned = panRef.current
        if (panned !== null && panned.pointerId === event.pointerId) {
          if (!cancelled && !panMovedRef.current) deselectNode()
          if (!cancelled) suppressClickRef.current = true
        }
      }
      nodeDragRef.current = null
      panRef.current = null
      panMovedRef.current = false
      setPanning(false)
      setDraggingNodeId(null)
      commitCamera()
      releasePointerCapture(event.currentTarget, event.pointerId)
    },
    [commitCamera, deselectNode, graph.nodes, selectNode, settleNodeDrag],
  )

  const handleClickCapture = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return
    suppressClickRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }, [])

  const toggleExpand = useCallback((nodeId: string) => {
    setExpandedNodeIds((current) => {
      const next = new Set(current)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
  }, [])

  const edgeGeometry = useMemo(() => {
    const byId = new Map(graph.nodes.map((node) => [node.id, node]))
    const geometry = new Map<string, { curve: Array<{ x: number; y: number }>; label: { x: number; y: number } }>()
    for (const edge of graph.edges) {
      const from = byId.get(edge.from)
      const to = byId.get(edge.to)
      if (from === undefined || to === undefined) continue
      const curve = routeEdgeCurve(from, edge.fromSocket, to, edge.toSocket, {
        from: placements.get(from.id),
        to: placements.get(to.id),
      })
      if (curve.length < 4) continue
      geometry.set(edge.id, { curve, label: curveMidpoint(curve) })
    }
    return geometry
  }, [graph.nodes, graph.edges, placements])

  const visibleEdges = useMemo(
    () =>
      graph.edges.filter(
        (edge) => edgeStatuses[edge.id] !== 'hidden' && edgeGeometry.has(edge.id),
      ),
    [graph.edges, edgeStatuses, edgeGeometry],
  )
  const visibleNodes = useMemo(
    () => graph.nodes.filter((node) => nodeStatuses[node.id] !== 'hidden'),
    [graph.nodes, nodeStatuses],
  )

  const selectionPath = useMemo(
    () => traceUpstreamPath(graph, selectedNodeId),
    [graph, selectedNodeId],
  )
  const hoverPath = useMemo(
    () => traceUpstreamPath(graph, hoveredNodeId),
    [graph, hoveredNodeId],
  )
  const selectionActive =
    selectedNodeId !== null &&
    selectionPath.hasSelection &&
    nodeStatuses[selectedNodeId] !== 'hidden'
  const hoverActive =
    hoveredNodeId !== null &&
    hoverPath.hasSelection &&
    nodeStatuses[hoveredNodeId] !== 'hidden'
  const traceMode: 'hover' | 'selection' | null = hoverActive
    ? 'hover'
    : selectionActive
      ? 'selection'
      : null
  const tracePath =
    traceMode === 'hover' ? hoverPath : traceMode === 'selection' ? selectionPath : null
  const traceEdgeIds = tracePath?.edgeIds ?? null
  const traceNodeIds = tracePath?.nodeIds ?? null
  const traceTargetId =
    traceMode === 'hover' ? hoveredNodeId : traceMode === 'selection' ? selectedNodeId : null

  const packetEdgeIdSet = useMemo(() => new Set(packetEdgeIds), [packetEdgeIds])

  const pipelineEdgeIds = useMemo(() => {
    const ids = new Set<string>()
    for (const edge of visibleEdges) {
      const status = edgeStatuses[edge.id]
      if (status === 'completed' || status === 'active') ids.add(edge.id)
    }
    return ids
  }, [visibleEdges, edgeStatuses])

  const orderedEdges = useMemo(() => {
    if (traceEdgeIds === null) return visibleEdges
    return [...visibleEdges].sort((a, b) => {
      const aTraced = traceEdgeIds.has(a.id) ? 1 : 0
      const bTraced = traceEdgeIds.has(b.id) ? 1 : 0
      return aTraced - bTraced
    })
  }, [visibleEdges, traceEdgeIds])

  const packetGroups = useMemo(() => {
    const groups: Array<{ edge: FlowGraphEdge; mode: 'hover' | 'selection' | 'playback' }> =
      []
    if (traceMode === 'hover') {
      if (traceEdgeIds === null) return groups
      for (const edge of orderedEdges) {
        if (traceEdgeIds.has(edge.id)) groups.push({ edge, mode: 'hover' })
      }
      return groups
    }
    if (traceMode === 'selection') {
      const ids = new Set<string>()
      for (const id of traceEdgeIds ?? []) ids.add(id)
      for (const id of packetEdgeIdSet) ids.add(id)
      for (const edge of orderedEdges) {
        if (!ids.has(edge.id)) continue
        groups.push({
          edge,
          mode: traceEdgeIds?.has(edge.id) === true ? 'selection' : 'playback',
        })
      }
      return groups
    }
    for (const edge of orderedEdges) {
      if (pipelineEdgeIds.has(edge.id)) groups.push({ edge, mode: 'playback' })
    }
    return groups
  }, [orderedEdges, packetEdgeIdSet, pipelineEdgeIds, traceEdgeIds, traceMode])

  const tracePacketPhase = useMemo(() => {
    const phases = new Map<string, number>()
    if (tracePath === null) return phases
    tracePath.orderedEdgeIds.forEach((edgeId, index) => {
      phases.set(edgeId, index * 0.16)
    })
    return phases
  }, [tracePath])

  useLayoutEffect(() => {
    const layer = packetLayerRef.current
    if (!layer || reducedMotion) return
    const animations: Animation[] = []
    for (const dot of layer.querySelectorAll<HTMLElement>('.flow-packet-dot')) {
      const raw = dot.dataset.points
      if (raw === undefined || raw === '' || typeof dot.animate !== 'function') continue
      const half = dot.offsetWidth / 2
      const frames: Keyframe[] = raw.split(';').map((pair) => {
        const [x, y] = pair.split(',').map(Number)
        return {
          transform: `translate(${(x ?? 0) - half}px, ${(y ?? 0) - half}px)`,
        }
      })
      if (frames.length < 2) continue
      frames.forEach((frame, index) => {
        frame.offset = index / (frames.length - 1)
        frame.easing = 'linear'
      })
      const duration = (Number(dot.dataset.duration) || 1.6) * 1000
      const delay = (Number(dot.dataset.delay) || 0) * 1000
      dot.style.animationName = 'none'
      animations.push(
        dot.animate(frames, { duration, delay: -delay, iterations: Infinity }),
      )
    }
    return () => {
      for (const animation of animations) animation.cancel()
    }
  }, [packetGroups, reducedMotion])

  const edgeVisual = (edge: FlowGraphEdge, status: FlowElementStatus | undefined) => {
    const active = status === 'active'
    const completed = status === 'completed'
    const onTrace = traceEdgeIds?.has(edge.id) ?? false
    const dimmed = traceEdgeIds !== null && !onTrace
    const accent = edgeAccent(edge)
    const color = active || completed ? accentColor(accent) : 'var(--flow-wire)'
    const baseWidth = active ? 2.6 : completed ? 2 : 1.7
    return {
      accent,
      stroke: onTrace ? 'var(--accent)' : color,
      strokeWidth: onTrace ? baseWidth + 0.3 : baseWidth,
      opacity: dimmed
        ? 0.24
        : onTrace
          ? 1
          : active
            ? 1
            : completed
              ? 0.92
              : 0.72,
      strokeDasharray: isDashedEdge(edge.kind) ? '5 4' : undefined,
      markerEnd: onTrace
        ? 'url(#flow-arrow-selected)'
        : active || completed
          ? `url(#flow-arrow-${accent})`
          : 'url(#flow-arrow-idle)',
      dimmed,
      active,
      onTrace,
      flowing: packetEdgeIdSet.has(edge.id),
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {/* Canvas toolbar: legend, interaction hint and camera controls are
          kept out of the graph area so they never cover a node. */}
      <div className="flex shrink-0 items-center gap-x-2 border-b border-border/70 bg-surface px-2 py-1.5 sm:flex-wrap sm:gap-x-2.5 sm:px-3">
        {/* The legend swipes horizontally on a phone instead of wrapping
            into rows that would shrink the canvas. */}
        <div className="scroll-row flex min-w-0 flex-1 items-center gap-x-2.5 overflow-x-auto sm:contents">
          <LegendChip className="bg-success" label="completed" />
          <LegendChip className="bg-accent" label="active" />
          <LegendChip className="bg-border-strong" label="pending" />
          <LegendChip className="bg-danger" label="rejected" />
          <LegendChip className="bg-purple" label="groups" />
          <span className="hidden shrink-0 items-center gap-2 border-l border-border pl-2.5 sm:flex">
            <span className="inline-flex shrink-0 items-center gap-1 text-[9.5px] text-text-muted">
              <span className="flow-legend-socket" data-kind="data" aria-hidden />
              data
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[9.5px] text-text-muted">
              <span className="flow-legend-socket" data-kind="branch" aria-hidden />
              branch
            </span>
          </span>
        </div>
        <span className="ml-auto hidden text-[10px] text-text-muted lg:inline">
          Drag nodes · drag canvas to pan · scroll to zoom · shift+scroll to pan
        </span>
        <div className="ml-auto flex items-center gap-1 lg:ml-2">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => zoomAt(1 / ZOOM_STEP)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none lg:min-h-0 lg:min-w-0"
          >
            <Minus className="size-3.5" aria-hidden />
          </button>
          <span
            ref={zoomLabelRef}
            className="w-9 text-center text-[10px] tabular-nums text-text-muted"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => zoomAt(ZOOM_STEP)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none lg:min-h-0 lg:min-w-0"
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
          <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
          <button
            type="button"
            aria-label="Fit to screen"
            title="Fit to screen"
            onClick={fitToScreen}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none lg:min-h-0 lg:min-w-0"
          >
            <Maximize2 className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Reset view"
            title="Reset view"
            onClick={() => applyCamera('top')}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1 text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none lg:min-h-0 lg:min-w-0"
          >
            <Crosshair className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className={`flow-canvas relative min-h-0 w-full flex-1 touch-none overflow-hidden bg-bg ${
          panning || draggingNodeId !== null
            ? 'cursor-grabbing select-none'
            : 'cursor-grab'
        } ${panning ? 'flow-canvas-panning' : ''} ${
          draggingNodeId !== null ? 'flow-canvas-node-dragging' : ''
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={stopInteraction}
        onPointerCancel={stopInteraction}
        onClickCapture={handleClickCapture}
        onDragStart={(event) => event.preventDefault()}
        role="application"
        aria-label="Animated SQL data-flow canvas"
        data-selected-node={selectedNodeId ?? undefined}
        data-hovered-node={hoverActive && hoveredNodeId !== null ? hoveredNodeId : undefined}
        data-trace-mode={traceMode ?? undefined}
      >
        <div
          ref={worldRef}
          className="absolute origin-top-left"
          style={{ width: canvasBounds.width, height: canvasBounds.height }}
        >
          <svg
            className="pointer-events-none absolute inset-0 z-0 overflow-visible"
            width={canvasBounds.width}
            height={canvasBounds.height}
            aria-hidden
          >
            <defs>
              {NODE_ACCENT_KEYS.map((key) => (
                <marker
                  key={key}
                  id={`flow-arrow-${key}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={accentColor(key)} />
                </marker>
              ))}
              <marker
                id="flow-arrow-idle"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--flow-wire)" />
              </marker>
              {/* Selection trace: same geometry as the operation markers,
                  but in the selection colour so the destination is
                  unmistakable at the end of the animated path. */}
              <marker
                id="flow-arrow-selected"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent)" />
              </marker>
            </defs>
            {orderedEdges.map((edge) => {
              const status = edgeStatuses[edge.id]
              const visual = edgeVisual(edge, status)
              const geometry = edgeGeometry.get(edge.id)
              if (geometry === undefined) return null
              const d = curvePath(geometry.curve)
              const labelPoint = geometry.label
              return (
                <g
                  key={edge.id}
                  className="flow-edge"
                  data-edge-id={edge.id}
                  data-from={edge.from}
                  data-to={edge.to}
                  data-kind={edge.kind}
                  data-status={status}
                  data-selected-path={
                    visual.onTrace && traceMode === 'selection' ? 'true' : undefined
                  }
                  data-hover-path={
                    visual.onTrace && traceMode === 'hover' ? 'true' : undefined
                  }
                >
                  {/* Soft halo under an active or traced wire so data
                      movement stands out without thickening the arrow. */}
                  {(visual.active || visual.flowing || visual.onTrace) && (
                    <path
                      d={d}
                      fill="none"
                      stroke={visual.onTrace ? 'var(--accent)' : accentColor(visual.accent)}
                      strokeWidth={visual.strokeWidth + 4.5}
                      strokeLinecap="round"
                      opacity={visual.onTrace ? 0.16 : visual.dimmed ? 0.05 : 0.12}
                      vectorEffect="non-scaling-stroke"
                      aria-hidden
                    />
                  )}
                  <path
                    id={`edge-path-${edge.id}`}
                    d={d}
                    fill="none"
                    stroke={visual.stroke}
                    strokeWidth={visual.strokeWidth}
                    strokeDasharray={visual.strokeDasharray}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity={visual.opacity}
                    markerEnd={visual.markerEnd}
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* Marching overlay: readable direction along the active route.
                      Traced edges use their own selection packets for
                      direction, so the stage-coloured march is suppressed
                      there to avoid two competing animations/colours. */}
                  {visual.flowing && !visual.onTrace && !reducedMotion && (
                    <path
                      d={d}
                      fill="none"
                      stroke={accentColor(visual.accent)}
                      strokeWidth={visual.strokeWidth + 1.4}
                      strokeDasharray="3 13"
                      strokeLinecap="round"
                      opacity={visual.dimmed ? 0.16 : 0.55}
                      className="flow-edge-active"
                      vectorEffect="non-scaling-stroke"
                      aria-hidden
                    />
                  )}
                  {edge.label !== undefined && (
                    <g opacity={visual.dimmed ? 0.3 : 1}>
                      <rect
                        x={labelPoint.x - (edge.label.length * 2.6 + 6)}
                        y={labelPoint.y - 8}
                        width={edge.label.length * 5.2 + 12}
                        height={14}
                        rx={4}
                        fill="var(--surface)"
                        stroke="var(--border)"
                        strokeWidth={0.75}
                      />
                      <text
                        x={labelPoint.x}
                        y={labelPoint.y + 2}
                        textAnchor="middle"
                        fontSize={8}
                        fill={edge.kind === 'rejected' ? 'var(--danger)' : 'var(--text-muted)'}
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          </svg>

          {/* Data packets: one layer above every wire, still behind the
              node surfaces. Each packet is a tiny HTML element whose
              transform keyframes walk the sampled wire (see the packet
              effect above): compositor-only motion, no SVG re-raster, and
              no per-frame repaint of the canvas layer the way the old
              SMIL motion and CSS `offset-distance` both required. */}
          {!reducedMotion && packetGroups.length > 0 && (
            <div className="flow-packets" ref={packetLayerRef} aria-hidden>
              {packetGroups.map(({ edge, mode }) => {
                const geometry = edgeGeometry.get(edge.id)
                if (geometry === undefined) return null
                const accent = edgeAccent(edge)
                const tracePacket = mode === 'hover' || mode === 'selection'
                const duration = mode === 'hover' ? 1.15 : tracePacket ? 1.25 : 1.6
                const phase = tracePacket ? (tracePacketPhase.get(edge.id) ?? 0) : 0
                const path = `path("${curvePath(geometry.curve)}")`
                const points = sampleCurve(geometry.curve)
                  .map((point) => `${Math.round(point.x * 10) / 10},${Math.round(point.y * 10) / 10}`)
                  .join(';')
                return (
                  <div
                    key={edge.id}
                    data-edge-id={edge.id}
                    data-mode={mode}
                    style={{
                      opacity: traceMode === 'selection' && !tracePacket ? 0.65 : 1,
                    }}
                  >
                    {Array.from({ length: PACKETS_PER_EDGE }, (_, packetIndex) => {
                      const lead = packetIndex === 0
                      const size = tracePacket
                        ? lead
                          ? 9
                          : 6
                        : lead
                          ? 8.4
                          : 5.6
                      return (
                        <span
                          key={packetIndex}
                          className="flow-packet-dot"
                          data-lead={lead ? 'true' : undefined}
                          data-points={points}
                          data-duration={duration}
                          data-delay={phase + packetIndex * (duration / PACKETS_PER_EDGE)}
                          style={{
                            width: size,
                            height: size,
                            color: tracePacket ? 'var(--accent)' : accentColor(accent),
                            opacity: tracePacket
                              ? lead
                                ? 1
                                : 0.6
                              : lead
                                ? 0.95
                                : 0.55,
                            offsetPath: path,
                            animationDuration: `${duration}s`,
                            animationDelay: `${-(phase + packetIndex * (duration / PACKETS_PER_EDGE))}s`,
                          }}
                        />
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}

          {visibleNodes.map((node) => (
            <FlowNodeView
              key={node.id}
              node={node}
              status={nodeStatuses[node.id] ?? 'pending'}
              selected={selectedNodeId === node.id}
              hovered={traceMode === 'hover' && hoveredNodeId === node.id}
              upstream={
                traceNodeIds !== null &&
                traceNodeIds.has(node.id) &&
                node.id !== traceTargetId
              }
              expanded={expandedNodeIds.has(node.id)}
              dragging={draggingNodeId === node.id}
              offsetX={(placements.get(node.id)?.x ?? node.x) - node.x}
              offsetY={(placements.get(node.id)?.y ?? node.y) - node.y}
              onSelect={selectNode}
              onHover={hoverNode}
              onToggleExpand={toggleExpand}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
