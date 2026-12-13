import { clonePlainDeep } from '@/utils/clonePlainDeep'
import type { DiagramAttrs, DiagramEdgeInstance, ModelLinkAttrs } from '../modelAttrs'
import { setDiagramScopedLinkValue } from './diagramScopedProperties'

export type DiagramHistoryCommand = { execute: () => void; undo: () => void }

export type EdgeTemplatePropertiesCommitInput = {
  /** Editor diagram id (lives on EditorDiagram, not on parsedAttrs) — used for dirty/history. */
  diagramId: string
  diagram: DiagramAttrs
  modelLinkId: string
  notationId: string
  relationId: string
  /** Placeholder key → new value (empty string is written as-is, the key is kept). */
  changes: Record<string, unknown>
  edgeInstanceId?: string | null
  linkAttrsFallback?: ModelLinkAttrs | null
  markDiagramDirty?: (diagramId: string) => void
  recordDiagramHistory?: (key: string, command: DiagramHistoryCommand) => void
  applyEdgeInstanceStyleSnapshot?: (
    diagramId: string,
    edgeId: string,
    attrs: Record<string, unknown> | undefined
  ) => void
}

const resolveEdgeInstance = (
  diagram: DiagramAttrs,
  modelLinkId: string,
  edgeInstanceId?: string | null
): DiagramEdgeInstance | null => {
  if (edgeInstanceId) {
    // A passed-but-missing id (e.g. the instance vanished in a live sync while the
    // popover was open) must not silently fall through to a sibling edge instance.
    return diagram.instances.edges.find(item => item.id === edgeInstanceId) ?? null
  }
  return diagram.instances.edges.find(item => item.modelLinkId === modelLinkId) ?? null
}

/**
 * Apply all edge-template popover values to the diagram-scoped relation property
 * bag of one edge instance in place (the properties-panel write path — no
 * `cloneDiagramAttrs` round trip) and record exactly ONE undo entry keyed like
 * the panel (`linkScoped:<edgeInstanceId>`), so popover and panel edits share the
 * same history semantics and one undo reverts every placeholder of the commit.
 */
export function commitEdgeTemplatePropertyChanges(
  input: EdgeTemplatePropertiesCommitInput
): boolean {
  const {
    diagramId,
    diagram,
    modelLinkId,
    notationId,
    relationId,
    changes,
    edgeInstanceId,
    linkAttrsFallback,
  } = input

  const edge = resolveEdgeInstance(diagram, modelLinkId, edgeInstanceId)
  if (!edge) return false

  const beforeAttrs = clonePlainDeep(edge.attrs)
  let changed = false
  for (const [key, value] of Object.entries(changes)) {
    const keyChanged = setDiagramScopedLinkValue({
      diagram,
      modelLinkId,
      notationId,
      relationId,
      key,
      value,
      linkAttrsFallback,
      edgeInstanceId,
    })
    if (keyChanged) changed = true
  }
  if (!changed) return false

  input.markDiagramDirty?.(diagramId)
  const afterAttrs = clonePlainDeep(edge.attrs)
  if (edgeInstanceId) {
    // History is keyed by the *resolved* instance id (identical to edgeInstanceId here —
    // a missing id never reaches this point).
    input.recordDiagramHistory?.(`linkScoped:${edge.id}`, {
      execute: () => input.applyEdgeInstanceStyleSnapshot?.(diagramId, edgeInstanceId, afterAttrs),
      undo: () => input.applyEdgeInstanceStyleSnapshot?.(diagramId, edgeInstanceId, beforeAttrs),
    })
  }
  return true
}
