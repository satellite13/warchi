import type { DiagramAttrs } from '../modelAttrs'

export type ControlPoint = { x: number; y: number }

export type NodeInstanceBinding = { instanceId: string }

export type EdgeInstanceBinding = { edgeId: string }

export type DiagramNodeLike = {
  x: number
  y: number
  width: number
  height: number
}

export type DiagramEdgeLike = {
  type?: string
  controlPoints?: unknown
  labelPosition?: number
  labelOffset?: number
}

export const readControlPointsFromAttrs = (
  attrs: Record<string, unknown> | undefined
): ControlPoint[] => {
  const raw = attrs?.controlPoints
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (point): point is { x: number; y: number } =>
        Boolean(point) &&
        typeof point === 'object' &&
        typeof (point as { x?: unknown }).x === 'number' &&
        typeof (point as { y?: unknown }).y === 'number'
    )
    .map(point => ({ x: point.x, y: point.y }))
}

/** Interior vertices of a routed polyline, without the two endpoints. */
export function polylineInteriorBends(
  path: ReadonlyArray<ControlPoint> | undefined
): ControlPoint[] {
  if (!path || path.length < 3) return []
  const bends: ControlPoint[] = []
  for (let index = 1; index < path.length - 1; index++) {
    const point = path[index]!
    const prev = bends.length > 0 ? bends[bends.length - 1]! : path[0]!
    if (point.x === prev.x && point.y === prev.y) continue
    bends.push({ x: point.x, y: point.y })
  }
  return bends
}

/**
 * An editable polyline that still renders as a plain polyline has no stored bends.
 * Copy the on-screen route so a double-click can delete a real control point
 * instead of the auto-routed path snapping back.
 */
export function seedEditablePolylineControlPoints(input: {
  stored: ControlPoint[]
  existingType?: string
  nextType?: string
  renderedPath?: ReadonlyArray<ControlPoint>
}): ControlPoint[] {
  if (input.stored.length > 0) return input.stored
  if (input.existingType !== 'polyline' || input.nextType !== 'editable-polyline') {
    return input.stored
  }
  const bends = polylineInteriorBends(input.renderedPath)
  return bends.length > 0 ? bends : input.stored
}

export type RenderedEdgeEndpoint = {
  nodeId?: string
  portId?: string
  outlineParam?: number
}

export type RenderedEdgeEndpoints = {
  from?: RenderedEdgeEndpoint
  to?: RenderedEdgeEndpoint
}

/**
 * Mirror papirus endpoint state into diagram attrs, including cleared ports.
 * A contour drop sets `outlineParam` and removes `portId`; leaving the previous
 * locked port in the snapshot makes the next sync jump back to that anchor.
 */
export function applyRenderedEdgeEndpointsToDiagram(
  diagramAttrs: DiagramAttrs,
  edgeIdToInstance: Map<string, EdgeInstanceBinding>,
  getEdgeByPapId: (papEdgeId: string) => RenderedEdgeEndpoints | null | undefined
): boolean {
  let changed = false

  for (const [papEdgeId, entity] of edgeIdToInstance) {
    const papEdge = getEdgeByPapId(papEdgeId)
    if (!papEdge) continue

    const edgeInst = diagramAttrs.instances.edges.find(edge => edge.id === entity.edgeId)
    if (!edgeInst) continue

    const fromNodeId = papEdge.from?.nodeId
    const toNodeId = papEdge.to?.nodeId
    const nextFromInstanceId =
      fromNodeId && fromNodeId.startsWith('instance-')
        ? fromNodeId.slice('instance-'.length)
        : edgeInst.sourceInstanceId
    const nextToInstanceId =
      toNodeId && toNodeId.startsWith('instance-')
        ? toNodeId.slice('instance-'.length)
        : edgeInst.targetInstanceId
    const nextFromPortId = papEdge.from?.portId ?? undefined
    const nextToPortId = papEdge.to?.portId ?? undefined
    const nextFromOutline = papEdge.from?.outlineParam
    const nextToOutline = papEdge.to?.outlineParam
    const currentFromPortId = edgeInst.attrs?.fromPortId as string | undefined
    const currentToPortId = edgeInst.attrs?.toPortId as string | undefined
    const currentFromOutline = edgeInst.attrs?.fromOutlineParam as number | undefined
    const currentToOutline = edgeInst.attrs?.toOutlineParam as number | undefined

    if (nextFromInstanceId !== edgeInst.sourceInstanceId) {
      edgeInst.sourceInstanceId = nextFromInstanceId
      changed = true
    }
    if (nextToInstanceId !== edgeInst.targetInstanceId) {
      edgeInst.targetInstanceId = nextToInstanceId
      changed = true
    }

    const portMatch = nextFromPortId === currentFromPortId && nextToPortId === currentToPortId
    const outlineMatch =
      nextFromOutline === currentFromOutline && nextToOutline === currentToOutline
    if (portMatch && outlineMatch) continue

    if (!edgeInst.attrs) edgeInst.attrs = {}
    if (nextFromPortId) edgeInst.attrs.fromPortId = nextFromPortId
    else delete edgeInst.attrs.fromPortId
    if (nextToPortId) edgeInst.attrs.toPortId = nextToPortId
    else delete edgeInst.attrs.toPortId
    if (nextFromOutline !== undefined) edgeInst.attrs.fromOutlineParam = nextFromOutline
    else delete edgeInst.attrs.fromOutlineParam
    if (nextToOutline !== undefined) edgeInst.attrs.toOutlineParam = nextToOutline
    else delete edgeInst.attrs.toOutlineParam

    if (Object.keys(edgeInst.attrs).length === 0) {
      delete edgeInst.attrs
    }
    changed = true
  }

  return changed
}

export const readControlPointsFromEdge = (edge: DiagramEdgeLike): ControlPoint[] => {
  const raw = edge.controlPoints
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (point): point is { x: number; y: number } =>
        Boolean(point) &&
        typeof point === 'object' &&
        typeof (point as { x?: unknown }).x === 'number' &&
        typeof (point as { y?: unknown }).y === 'number'
    )
    .map(point => ({ x: point.x, y: point.y }))
}

export const areControlPointsEqual = (a: ControlPoint[], b: ControlPoint[]): boolean =>
  a.length === b.length &&
  a.every((point, index) => point.x === b[index]?.x && point.y === b[index]?.y)

export function applyNodePositionsToDiagram(
  diagramAttrs: DiagramAttrs,
  papNodeIds: string[],
  nodeIdToInstance: Map<string, NodeInstanceBinding>,
  getNodeByPapId: (papNodeId: string) => DiagramNodeLike | null | undefined
): boolean {
  let changed = false
  for (const papNodeId of papNodeIds) {
    const entity = nodeIdToInstance.get(papNodeId)
    if (!entity) continue
    const papNode = getNodeByPapId(papNodeId)
    if (!papNode) continue
    const instance = diagramAttrs.instances.nodes.find(n => n.id === entity.instanceId)
    if (!instance) continue
    if (
      instance.x !== papNode.x ||
      instance.y !== papNode.y ||
      instance.width !== papNode.width ||
      instance.height !== papNode.height
    ) {
      instance.x = papNode.x
      instance.y = papNode.y
      instance.width = papNode.width
      instance.height = papNode.height
      changed = true
    }
  }
  return changed
}

export function applyEditablePolylineControlPointChangesToDiagram(
  diagramAttrs: DiagramAttrs,
  edgeIdToInstance: Map<string, EdgeInstanceBinding>,
  getEdgeByPapId: (papEdgeId: string) => DiagramEdgeLike | null | undefined
): boolean {
  let changed = false

  for (const [papEdgeId, entity] of edgeIdToInstance) {
    const papEdge = getEdgeByPapId(papEdgeId)
    if (!papEdge || papEdge.type !== 'editable-polyline') continue

    const edgeInst = diagramAttrs.instances.edges.find(edge => edge.id === entity.edgeId)
    if (!edgeInst) continue

    const nextControlPoints = readControlPointsFromEdge(papEdge)
    const currentControlPoints = readControlPointsFromAttrs(edgeInst.attrs)
    const controlPointsChanged = !areControlPointsEqual(nextControlPoints, currentControlPoints)

    const currentStyle =
      edgeInst.attrs?.diagramStyle && typeof edgeInst.attrs.diagramStyle === 'object'
        ? (edgeInst.attrs.diagramStyle as Record<string, unknown>)
        : undefined
    const needsTypePromote = currentStyle?.edgeType !== 'editable-polyline'

    if (!controlPointsChanged && !needsTypePromote) continue

    if (!edgeInst.attrs) edgeInst.attrs = {}
    if (controlPointsChanged) {
      if (nextControlPoints.length > 0) edgeInst.attrs.controlPoints = nextControlPoints
      else delete edgeInst.attrs.controlPoints
    }
    if (needsTypePromote) {
      edgeInst.attrs.diagramStyle = {
        ...(currentStyle ?? {}),
        edgeType: 'editable-polyline',
      }
    }

    if (Object.keys(edgeInst.attrs).length === 0) {
      delete edgeInst.attrs
    }
    changed = true
  }

  return changed
}

/** Papirus defaults when diagram attrs never stored a custom label layout. */
export const DEFAULT_EDGE_LABEL_POSITION = 0.5
export const DEFAULT_EDGE_LABEL_OFFSET = 0

const isLabelLayoutValueChanged = (
  next: number | undefined,
  current: number | undefined,
  fallbackDefault: number
): boolean => {
  if (typeof next !== 'number') return false
  if (current === undefined) {
    // Persist only when the renderer differs from the papirus default —
    // otherwise every UI mouseup would dirty the diagram with 0.5/0.
    return Math.abs(next - fallbackDefault) > 1e-6
  }
  return Math.abs(current - next) > 1e-6
}

/**
 * Persist edge label layout from papirus back into diagramStyle.
 */
export function applyEdgeLabelLayoutChangesToDiagram(
  diagramAttrs: DiagramAttrs,
  edgeIdToInstance: Map<string, EdgeInstanceBinding>,
  getEdgeByPapId: (papEdgeId: string) => DiagramEdgeLike | null | undefined
): boolean {
  let changed = false

  for (const [papEdgeId, entity] of edgeIdToInstance) {
    const papEdge = getEdgeByPapId(papEdgeId)
    if (!papEdge) continue

    const edgeInst = diagramAttrs.instances.edges.find(edge => edge.id === entity.edgeId)
    if (!edgeInst) continue

    const nextPosition = papEdge.labelPosition
    const nextOffset = papEdge.labelOffset
    if (typeof nextPosition !== 'number' && typeof nextOffset !== 'number') continue

    const currentStyle =
      edgeInst.attrs?.diagramStyle && typeof edgeInst.attrs.diagramStyle === 'object'
        ? (edgeInst.attrs.diagramStyle as Record<string, unknown>)
        : undefined
    const currentPosition =
      typeof currentStyle?.edgeLabelPosition === 'number'
        ? currentStyle.edgeLabelPosition
        : undefined
    const currentOffset =
      typeof currentStyle?.edgeLabelOffset === 'number' ? currentStyle.edgeLabelOffset : undefined

    const positionChanged = isLabelLayoutValueChanged(
      typeof nextPosition === 'number' ? nextPosition : undefined,
      currentPosition,
      DEFAULT_EDGE_LABEL_POSITION
    )
    const offsetChanged = isLabelLayoutValueChanged(
      typeof nextOffset === 'number' ? nextOffset : undefined,
      currentOffset,
      DEFAULT_EDGE_LABEL_OFFSET
    )

    if (!positionChanged && !offsetChanged) continue

    if (!edgeInst.attrs) edgeInst.attrs = {}
    edgeInst.attrs.diagramStyle = {
      ...(currentStyle ?? {}),
      ...(typeof nextPosition === 'number' ? { edgeLabelPosition: nextPosition } : {}),
      ...(typeof nextOffset === 'number' ? { edgeLabelOffset: nextOffset } : {}),
    }
    changed = true
  }

  return changed
}

export function applyNodeAndEditablePolylineChangesToDiagram(
  diagramAttrs: DiagramAttrs,
  papNodeIds: string[],
  nodeIdToInstance: Map<string, NodeInstanceBinding>,
  edgeIdToInstance: Map<string, EdgeInstanceBinding>,
  getNodeByPapId: (papNodeId: string) => DiagramNodeLike | null | undefined,
  getEdgeByPapId: (papEdgeId: string) => DiagramEdgeLike | null | undefined
): { nodeChanged: boolean; controlPointsChanged: boolean } {
  const nodeChanged = applyNodePositionsToDiagram(
    diagramAttrs,
    papNodeIds,
    nodeIdToInstance,
    getNodeByPapId
  )
  const controlPointsChanged = applyEditablePolylineControlPointChangesToDiagram(
    diagramAttrs,
    edgeIdToInstance,
    getEdgeByPapId
  )
  return { nodeChanged, controlPointsChanged }
}

export type PersistHistoryRendererLayoutInput = {
  source: DiagramAttrs
  papNodeIds: string[]
  nodeIdToInstance: Map<string, NodeInstanceBinding>
  edgeIdToInstance: Map<string, EdgeInstanceBinding>
  getNodeByPapId: (papNodeId: string) => DiagramNodeLike | null | undefined
  getEdgeByPapId: (
    papEdgeId: string
  ) => (DiagramEdgeLike & RenderedEdgeEndpoints) | null | undefined
}

/**
 * After papirus undo/redo, write current renderer nodes and editable-polyline
 * bends into one attrs snapshot. Splitting those writes lets syncDiagram
 * re-apply stale controlPoints from the first emit.
 */
export function persistHistoryRendererLayout(input: PersistHistoryRendererLayoutInput): {
  next: DiagramAttrs
  changed: boolean
} {
  const next = JSON.parse(JSON.stringify(input.source)) as DiagramAttrs
  const { nodeChanged, controlPointsChanged } = applyNodeAndEditablePolylineChangesToDiagram(
    next,
    input.papNodeIds,
    input.nodeIdToInstance,
    input.edgeIdToInstance,
    input.getNodeByPapId,
    input.getEdgeByPapId
  )
  const endpointsChanged = applyRenderedEdgeEndpointsToDiagram(
    next,
    input.edgeIdToInstance,
    input.getEdgeByPapId
  )
  return { next, changed: nodeChanged || controlPointsChanged || endpointsChanged }
}

/**
 * Window mouseup after a drag that did not already commit history.
 * Node sizes, note text and edge captions are renderer drift: writing them
 * here marks a saved diagram dirty on the next click or pan.
 */
export function buildPointerUpRendererSnapshot(input: {
  source: DiagramAttrs
  edgeIdToInstance: Map<string, EdgeInstanceBinding>
  getEdgeByPapId: (
    papEdgeId: string
  ) => (DiagramEdgeLike & RenderedEdgeEndpoints) | null | undefined
}): { next: DiagramAttrs; changed: boolean } {
  const next = JSON.parse(JSON.stringify(input.source)) as DiagramAttrs
  const endpointsChanged = applyRenderedEdgeEndpointsToDiagram(
    next,
    input.edgeIdToInstance,
    input.getEdgeByPapId
  )
  const controlPointsChanged = applyEditablePolylineControlPointChangesToDiagram(
    next,
    input.edgeIdToInstance,
    input.getEdgeByPapId
  )
  const labelLayoutChanged = applyEdgeLabelLayoutChangesToDiagram(
    next,
    input.edgeIdToInstance,
    input.getEdgeByPapId
  )
  return {
    next,
    changed: endpointsChanged || controlPointsChanged || labelLayoutChanged,
  }
}

/** Movement below this is a click, not a geometry edit. */
export const CANVAS_POINTER_CLICK_SLOP_PX = 4

export function canvasPointerMoved(
  start: { x: number; y: number } | null,
  end: { x: number; y: number },
  slopPx = CANVAS_POINTER_CLICK_SLOP_PX
): boolean {
  if (!start) return false
  return Math.abs(end.x - start.x) > slopPx || Math.abs(end.y - start.y) > slopPx
}
