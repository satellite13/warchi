import type { Ref } from 'vue'
import i18n from '@/i18n'
import type { ModelData } from '@/types/entities'
import type { BatchConflictItem, DiagramNameVersionConflict } from './useModelBatchSave'
import { parseDiagramNameVersionConflict } from './useModelBatchSave'
import type { EditorDiagram, EditorLink, EditorNode, ModelEditorState } from '../types'
import { applyDiagramGarbageSanitizeToState } from '../utils/sanitizeDiagramInstances'
import {
  applyBatchRemapping,
  batchSave,
  buildBatchSaveRequest,
  findBlankNamedBatchNodes,
  hasBatchChanges,
  isValidBatchResponse,
  parseBatchSaveConflictDetails,
  refreshBatchSavedEntityTimestamps,
} from './useModelBatchSave'
import {
  remapNodeIds,
  saveDiagrams,
  saveLinks,
  saveModelMetadata,
  saveNodes,
} from './modelEditorSavePipeline'
import { ensureDirtyPendingDiagramAttrsLoaded } from './ensureDiagramAttrs'

type ExecuteModelEditorSaveOptions = {
  model: Ref<ModelData | null>
  modelDirty: Ref<boolean>
  modelInitialName: Ref<string>
  modelCatalog: Ref<ModelData[]>
  state: Ref<ModelEditorState>
  pendingForceBatch: Ref<boolean>
  batchSaveConflict: Ref<BatchConflictItem[] | null>
  diagramNameVersionConflict?: Ref<DiagramNameVersionConflict | null>
  saveError: Ref<string | null>
  remoteCascadeConflictLinkIds?: ReadonlySet<string>
  onProgress: (msg: string) => void
  scheduleSaveErrorClear: () => void
  onMetadataSaved?: () => void
  isCurrent?: () => boolean
  onIdsRemapped?: (maps: {
    nodeIdMap: Record<string, string>
    linkIdMap: Record<string, string>
    diagramIdMap: Record<string, string>
  }) => void
}

const t = (key: string, params?: Record<string, unknown>): string =>
  String(i18n.global.t(key, params ?? {}))

/** Same dirty filters as batch/legacy pipelines — used only for guarded fallback detection. */
export function hasLegacyEntitySaveWork(
  nodes: EditorNode[],
  links: EditorLink[],
  diagrams: EditorDiagram[]
): boolean {
  const entityNeedsSave = (row: {
    _isNew?: boolean
    _isDirty?: boolean
    _isDeleted?: boolean
  }): boolean =>
    Boolean(
      (row._isNew && !row._isDeleted) ||
      (row._isDirty && !row._isDeleted && !row._isNew) ||
      (row._isDeleted && !row._isNew)
    )

  return (
    nodes.some(entityNeedsSave) || links.some(entityNeedsSave) || diagrams.some(entityNeedsSave)
  )
}

export async function executeModelEditorSave(
  options: ExecuteModelEditorSaveOptions
): Promise<boolean> {
  const modelValue = options.model.value
  if (!modelValue) return false
  if ((options.remoteCascadeConflictLinkIds?.size ?? 0) > 0) {
    options.saveError.value = t('models.remoteCascadeSaveBlocked', {
      count: options.remoteCascadeConflictLinkIds?.size ?? 0,
    })
    return false
  }

  try {
    const submitted = options.modelDirty.value ? { ...modelValue } : null
    const forceBatch = options.pendingForceBatch.value
    options.pendingForceBatch.value = false
    await ensureDirtyPendingDiagramAttrsLoaded(() => options.state.value)
    if (options.isCurrent?.() === false) return false
    applyDiagramGarbageSanitizeToState(options.state.value)
    const { ownerId, modelId, nodes, links, diagrams } = options.state.value
    const batchRequest = buildBatchSaveRequest(nodes, links, diagrams, { force: forceBatch })
    const needsLegacySave = hasLegacyEntitySaveWork(nodes, links, diagrams)
    const blankNamedNodes = findBlankNamedBatchNodes(nodes)

    if (submitted) {
      options.onProgress(t('models.saveUpdatingModel', { name: submitted.name }))
      const { data } = await saveModelMetadata(submitted, options.modelCatalog.value)
      if (options.isCurrent?.() === false || !options.model.value) return false
      const latest = options.model.value
      const changed =
        latest.name !== submitted.name ||
        latest.version !== submitted.version ||
        latest.ownerId !== submitted.ownerId
      options.model.value = changed
        ? { ...data, name: latest.name, version: latest.version, ownerId: latest.ownerId }
        : data
      options.modelInitialName.value = data.name
      options.modelDirty.value = changed
      options.onMetadataSaved?.()
    }

    if (blankNamedNodes.length > 0) {
      options.saveError.value = t('models.batchSaveBlankNodeName', {
        count: blankNamedNodes.length,
      })
      options.scheduleSaveErrorClear()
      return false
    }

    // Batch is the primary path for node/link/diagram create/update/delete.
    // Legacy per-entity pipeline remains only as a guarded fallback for unexpected
    // dirty state that somehow was not captured by buildBatchSaveRequest.
    if (hasBatchChanges(batchRequest)) {
      const batchResult = await batchSave(modelId, batchRequest)
      if (options.isCurrent?.() === false) return false
      if (batchResult.success) {
        if (!isValidBatchResponse(batchResult.data)) {
          options.saveError.value = t('models.batchSaveInvalidResponse')
          options.scheduleSaveErrorClear()
          return false
        }
        const current = options.state.value
        applyBatchRemapping(
          batchResult.data,
          current.nodes,
          current.links,
          current.diagrams,
          batchRequest
        )
        options.onIdsRemapped?.(batchResult.data)
        await refreshBatchSavedEntityTimestamps(
          { nodes: current.nodes, links: current.links, diagrams: current.diagrams },
          batchRequest,
          batchResult.data
        )
      } else if (batchResult.error.status === 409) {
        const conflicts = parseBatchSaveConflictDetails(batchResult.error.details)
        if (conflicts && conflicts.length > 0) {
          options.batchSaveConflict.value = conflicts
          return false
        }
        const nameVersion = parseDiagramNameVersionConflict(batchResult.error.details)
        if (
          nameVersion?.error === 'DIAGRAM_NAME_VERSION_IN_TRASH' &&
          options.diagramNameVersionConflict
        ) {
          options.diagramNameVersionConflict.value = nameVersion
          return false
        }
        if (nameVersion?.error === 'DIAGRAM_NAME_VERSION_EXISTS') {
          options.saveError.value = t('models.diagramConflictMessage')
          options.scheduleSaveErrorClear()
          return false
        }
        options.saveError.value = batchResult.error.message || t('models.batchSaveVersionConflict')
        options.scheduleSaveErrorClear()
        return false
      } else {
        options.saveError.value = batchResult.error.message
        options.scheduleSaveErrorClear()
        return false
      }
    } else if (needsLegacySave) {
      console.warn(
        '[ModelEditorSave] Unexpected dirty entity state without batch changes; falling back to legacy save pipeline'
      )
      const newNodeIdMap = await saveNodes(nodes, modelId, ownerId, options.onProgress)
      remapNodeIds(newNodeIdMap, links, diagrams)
      await saveLinks(links, diagrams, modelId, ownerId, options.onProgress)
      await saveDiagrams(diagrams, ownerId, modelId, options.onProgress)
    }

    if (options.isCurrent?.() === false) return false
    const keep = (ids: string[]) => {
      const confirmed = new Set(ids)
      return (row: EditorNode | EditorLink | EditorDiagram) =>
        !row._isDeleted || (!row._isNew && !confirmed.has(row.id))
    }
    options.state.value.nodes = options.state.value.nodes.filter(keep(batchRequest.nodes.delete))
    options.state.value.links = options.state.value.links.filter(keep(batchRequest.links.delete))
    options.state.value.diagrams = options.state.value.diagrams.filter(
      keep(batchRequest.diagrams.delete)
    )
    return true
  } catch (error) {
    options.saveError.value = error instanceof Error ? error.message : t('models.saveFailedGeneric')
    options.scheduleSaveErrorClear()
    return false
  }
}
