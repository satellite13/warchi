export function connectDropKind(input: {
  toPortId?: string
  toEdgeId?: string
  toOutlineParam?: number
  outlineMode: boolean
}): 'node' | 'edge' {
  if (input.toPortId) return 'node'
  if (input.toEdgeId) return 'edge'
  if (input.outlineMode && input.toOutlineParam !== undefined) return 'edge'
  return 'node'
}

/** Same radius papirus uses for a port click (`ANCHOR_POINT_HITBOX_RADIUS`). */
const PORT_HIT_RADIUS = 10

/**
 * A drop papirus reported as an edge hit can still be a port: the edge that
 * already occupies the port has its endpoint on that port, so the distances tie
 * and the stroke wins. If the drop point is inside a port hitbox, it is a node.
 */
export function portAtPoint(input: {
  point: { x: number; y: number }
  nodes: readonly {
    id: string
    anchors: readonly { id: string; x: number; y: number }[]
  }[]
  radius?: number
}): { nodeId: string; portId: string } | null {
  const radius = input.radius ?? PORT_HIT_RADIUS
  const radiusSq = radius * radius
  let best: { nodeId: string; portId: string; dist: number } | null = null
  for (const node of input.nodes) {
    for (const anchor of node.anchors) {
      const dx = input.point.x - anchor.x
      const dy = input.point.y - anchor.y
      const dist = dx * dx + dy * dy
      if (dist > radiusSq) continue
      if (!best || dist < best.dist) {
        best = { nodeId: node.id, portId: `anchor:${anchor.id}`, dist }
      }
    }
  }
  return best ? { nodeId: best.nodeId, portId: best.portId } : null
}
