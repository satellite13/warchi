import type { DiagramEdgeInstance, DiagramNodeInstance } from '../../modelAttrs'
import { isEdgeAnchorInstance } from '../../utils/diagramOnlyInstances'

export type FloatingStylePanelTarget = {
  /** Node = clicked component, edge = clicked line. */
  kind: 'node' | 'edge'
  /** Papirus element id ('instance-…' or 'edge-…'). */
  papElementId: string
  /** Node instance id or edge instance id. */
  instanceId: string
  /** modelNodeId for nodes, modelLinkId for edges. */
  modelEntityId: string
  /** Container-relative mouse position of the click that opened the toolbar. */
  clickPoint?: { x: number; y: number } | null
}

/**
 * Resolve the floating style toolbar target from papirus selection ids.
 * The toolbar opens for exactly one selected element — a node instance or a
 * line. Multi-selections, invisible edge anchors, composite figures (dedicated
 * composite editor) and diagram-only edges (no relation to style/restore)
 * fall back to the existing right-panel editors.
 */
export function resolveFloatingStylePanelTarget(input: {
  elementIds: readonly string[]
  nodeInstances: readonly DiagramNodeInstance[]
  edgeInstances: readonly DiagramEdgeInstance[]
  /** Effective-style predicate: composites are edited in the dedicated composite panel. */
  isCompositeInstance: (instance: DiagramNodeInstance) => boolean
}): FloatingStylePanelTarget | null {
  if (input.elementIds.length !== 1) return null
  const papElementId = input.elementIds[0]!

  if (papElementId.startsWith('instance-')) {
    const instanceId = papElementId.slice('instance-'.length)
    const instance = input.nodeInstances.find(item => item.id === instanceId)
    if (!instance || isEdgeAnchorInstance(instance) || input.isCompositeInstance(instance)) {
      return null
    }
    return {
      kind: 'node',
      papElementId,
      instanceId,
      modelEntityId: instance.modelNodeId,
      clickPoint: null,
    }
  }

  if (papElementId.startsWith('edge-')) {
    const instanceId = papElementId.slice('edge-'.length)
    const edge = input.edgeInstances.find(item => item.id === instanceId)
    // Mirror the right-panel style tab rules: diagram-only lines and lines
    // without a model link have no relation style to show or restore.
    if (!edge || edge.attrs?.isDiagramOnly === true || !edge.modelLinkId) return null
    return {
      kind: 'edge',
      papElementId,
      instanceId,
      modelEntityId: edge.modelLinkId,
      clickPoint: null,
    }
  }

  return null
}
