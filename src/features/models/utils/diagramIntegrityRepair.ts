import type { DiagramAttrs } from '../modelAttrs'
import { removeOrphanEdgeAnchors } from './edgeAnchorSync'

function withoutOrphanAnchors(attrs: DiagramAttrs): DiagramAttrs {
  return removeOrphanEdgeAnchors(attrs).nextAttrs
}

export function removeIntegrityNode(attrs: DiagramAttrs, instanceId: string): DiagramAttrs {
  const next = structuredClone(attrs)
  next.instances.nodes = next.instances.nodes.filter(node => node.id !== instanceId)
  next.instances.edges = next.instances.edges.filter(
    edge => edge.sourceInstanceId !== instanceId && edge.targetInstanceId !== instanceId
  )
  return withoutOrphanAnchors(next)
}

export function removeIntegrityEdge(attrs: DiagramAttrs, instanceId: string): DiagramAttrs {
  const next = structuredClone(attrs)
  next.instances.edges = next.instances.edges.filter(edge => edge.id !== instanceId)
  return withoutOrphanAnchors(next)
}

/** Keeps the first node and the first edge with this id; drops the extra records. */
export function dedupeIntegrityInstance(attrs: DiagramAttrs, instanceId: string): DiagramAttrs {
  const next = structuredClone(attrs)
  let keptNode = false
  next.instances.nodes = next.instances.nodes.filter(node => {
    if (node.id !== instanceId) return true
    if (keptNode) return false
    keptNode = true
    return true
  })
  let keptEdge = false
  next.instances.edges = next.instances.edges.filter(edge => {
    if (edge.id !== instanceId) return true
    if (keptEdge) return false
    keptEdge = true
    return true
  })
  return next
}

export function realignIntegrityEdge(
  attrs: DiagramAttrs,
  instanceId: string,
  link: { sourceId: string; targetId: string }
): DiagramAttrs | null {
  const source = attrs.instances.nodes.find(node => node.modelNodeId === link.sourceId)
  const target = attrs.instances.nodes.find(node => node.modelNodeId === link.targetId)
  if (!source || !target) return null
  const next = structuredClone(attrs)
  const edge = next.instances.edges.find(item => item.id === instanceId)
  if (!edge) return null
  edge.sourceInstanceId = source.id
  edge.targetInstanceId = target.id
  if (edge.attrs) {
    delete edge.attrs.fromPortId
    delete edge.attrs.toPortId
    delete edge.attrs.fromOutlineParam
    delete edge.attrs.toOutlineParam
    delete edge.attrs.controlPoints
    if (Object.keys(edge.attrs).length === 0) delete edge.attrs
  }
  const alreadyDrawn = next.instances.edges.some(
    other =>
      other.id !== edge.id &&
      other.modelLinkId === edge.modelLinkId &&
      other.sourceInstanceId === edge.sourceInstanceId &&
      other.targetInstanceId === edge.targetInstanceId
  )
  if (alreadyDrawn) {
    next.instances.edges = next.instances.edges.filter(item => item.id !== edge.id)
  }
  return withoutOrphanAnchors(next)
}
