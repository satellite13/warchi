import { computed, watch, type Ref } from 'vue'
import type { DiagramRenderer } from '@ngroznykh/papirus'
import type { ModelData } from '@/types/entities'
import type { ModelEditorState } from '../types'
import { useDiagramEditLock } from './useDiagramEditLock'
import { useDiagramRealtimeCollab } from './useDiagramRealtimeCollab'
import { useModelLiveSync, type UseModelLiveSyncOptions } from './useModelLiveSync'

export function useModelEditorSync(options: {
  modelId: Ref<string | null | undefined>
  state: Ref<ModelEditorState>
  model: Ref<ModelData | null>
  enabled: Ref<boolean>
  isLoading: Ref<boolean>
  initialSnapshotReady: Ref<boolean>
  catalogReady: Ref<boolean>
  isSaving: Ref<boolean>
  modelDirty: Ref<boolean>
  selectedDiagramId: Ref<string | null>
  activeDiagramUpdatedAt: Ref<string | null | undefined>
  isActiveDiagramLatest: Ref<boolean>
  isDiagramReadOnlyBaseline: Ref<boolean>
  canEditModel: Ref<boolean>
  canInspectDiagramJson: Ref<boolean>
  isSelectedDiagramPersistedOnServer: Ref<boolean>
  /** Несохранённые правки открытой диаграммы: lock не отпускается в фоне */
  hasUnsavedDiagramChanges: Ref<boolean>
  diagramScopeReady?: Ref<boolean>
  currentUserId: Ref<string | null | undefined>
  getDiagramRenderer: () => DiagramRenderer | null
  ensureNotationRelationsAndRules: (notationId: string) => Promise<void>
  reconcileMaterializedRows?: () => void
  onRemoteSnapshotApplied?: () => void
  onModelUnavailable?: (status: number) => void
  /** События комментариев из топика модели (`type: 'diagram_comment'`) */
  onDiagramCommentEvent?: (msg: Record<string, unknown>) => void
  granularSync?: UseModelLiveSyncOptions['granularSync']
  boundedSync?: UseModelLiveSyncOptions['boundedSync']
}) {
  const diagramEditLock = useDiagramEditLock({
    modelId: options.modelId,
    selectedDiagramId: options.selectedDiagramId,
    isActiveDiagramLatest: options.isActiveDiagramLatest,
    canEditModel: options.canEditModel,
    isSelectedDiagramPersistedOnServer: options.isSelectedDiagramPersistedOnServer,
    hasUnsavedDiagramChanges: () => options.hasUnsavedDiagramChanges.value,
  })

  watch(
    [
      () => diagramEditLock.isBlockedByOther.value,
      () => options.activeDiagramUpdatedAt.value,
      () => diagramEditLock.remoteDiagramUpdatedAt.value,
    ],
    () => {
      if (diagramEditLock.isBlockedByOther.value) {
        diagramEditLock.evaluateServerNewer(options.activeDiagramUpdatedAt.value ?? null)
      }
    }
  )

  const diagramLocksForTree = computed(() => diagramEditLock.locksList.value)
  const listedLock = computed(() =>
    diagramLocksForTree.value.find(
      l => l.isLocked && l.diagramId === options.selectedDiagramId.value
    )
  )
  const diagramLockBlockedByOther = computed(
    () =>
      options.isActiveDiagramLatest.value &&
      options.isSelectedDiagramPersistedOnServer.value &&
      !options.isDiagramReadOnlyBaseline.value &&
      (diagramEditLock.isBlockedByOther.value ||
        (!options.canEditModel.value && !!listedLock.value))
  )
  const diagramLockHolderName = computed(
    () => diagramEditLock.lockHolderDisplay.value ?? listedLock.value?.lockedByDisplay ?? '—'
  )
  const diagramLockServerNewerWhileBlocked = computed(
    () => diagramEditLock.serverNewerWhileBlocked.value
  )

  const activeDiagram = computed(() =>
    options.selectedDiagramId.value
      ? (options.state.value.diagrams.find(
          diagram => diagram.id === options.selectedDiagramId.value && !diagram._isDeleted
        ) ?? null)
      : null
  )

  const isDiagramLockHolder = computed(
    () =>
      options.canEditModel.value &&
      !!activeDiagram.value &&
      options.isActiveDiagramLatest.value &&
      options.isSelectedDiagramPersistedOnServer.value &&
      diagramEditLock.isLockHeld.value &&
      !diagramEditLock.isBlockedByOther.value
  )

  const isDiagramReadOnly = computed(
    () =>
      !options.canInspectDiagramJson.value ||
      options.isDiagramReadOnlyBaseline.value ||
      diagramLockBlockedByOther.value ||
      (options.isSelectedDiagramPersistedOnServer.value &&
        options.isActiveDiagramLatest.value &&
        !isDiagramLockHolder.value)
  )

  const collab = useDiagramRealtimeCollab({
    state: options.state,
    selectedDiagramId: options.selectedDiagramId,
    currentUserId: options.currentUserId,
    getDiagramRenderer: options.getDiagramRenderer,
    isLockHolder: isDiagramLockHolder,
    isSpectator: diagramLockBlockedByOther,
    ready: options.diagramScopeReady,
    hasChanges: options.hasUnsavedDiagramChanges,
    lockEpoch: computed(() =>
      isDiagramLockHolder.value
        ? (diagramEditLock.heldEpoch?.value ?? null)
        : (listedLock.value?.lockEpoch ?? null)
    ),
    serverLease: listedLock,
    serverRevision: computed(() => {
      const lease = listedLock.value
      if (isDiagramLockHolder.value && lease?.lockEpoch !== diagramEditLock.heldEpoch?.value) {
        return undefined
      }
      return lease?.liveRevision
    }),
    preserveLocalCanvasAfterLockLoss: diagramEditLock.preserveLocalCanvasAfterLockLoss,
    onDiagramCommentEvent: options.onDiagramCommentEvent,
  })

  useModelLiveSync({
    modelId: options.modelId,
    state: options.state,
    model: options.model,
    enabled: options.enabled,
    isLoading: options.isLoading,
    initialSnapshotReady: options.initialSnapshotReady,
    catalogReady: options.catalogReady,
    isSaving: options.isSaving,
    modelDirty: options.modelDirty,
    ensureNotationRelationsAndRules: options.ensureNotationRelationsAndRules,
    reconcileMaterializedRows: options.reconcileMaterializedRows,
    onRemoteSnapshotApplied: options.onRemoteSnapshotApplied,
    openDiagramId: options.selectedDiagramId,
    currentUserId: options.currentUserId,
    preserveOpenDiagramCanvasInstances: computed(
      () =>
        !diagramLockBlockedByOther.value || diagramEditLock.preserveLocalCanvasAfterLockLoss.value
    ),
    onModelTopicBroadcast: collab.handleModelTopicBroadcast,
    onTopicConnection: collab.onConnection,
    receiveOwnModelChanges: diagramLockBlockedByOther,
    onModelUnavailable: options.onModelUnavailable,
    granularSync: options.granularSync,
    boundedSync: options.boundedSync,
  })

  async function handleReloadModelForDiagramLock(loadModel: () => Promise<void>): Promise<void> {
    await diagramEditLock.reloadAfterRemoteChange(loadModel)
  }

  return {
    diagramEditLock,
    diagramLocksForTree,
    diagramLockBlockedByOther,
    diagramLockHolderName,
    diagramLockServerNewerWhileBlocked,
    isDiagramLockHolder,
    isDiagramReadOnly,
    remoteEditorPointer: collab.remoteEditorPointer,
    diagramSpectators: collab.diagramSpectators,
    liveScene: collab.liveScene,
    liveStatus: collab.liveStatus,
    liveCanvasEpoch: collab.liveCanvasEpoch,
    onLiveCollaborationGesture: collab.onLiveCollaborationGesture,
    scheduleDebouncedLivePush: collab.scheduleDebouncedLivePush,
    onCanvasMouseMoveForPointer: collab.onCanvasMouseMoveForPointer,
    onCanvasMouseLeaveForPointer: collab.onCanvasMouseLeaveForPointer,
    handleReloadModelForDiagramLock,
    verifyLockBeforeSave: diagramEditLock.verifyLockBeforeSave,
    lockLost: diagramEditLock.lockLost,
    retryAcquire: diagramEditLock.retryAcquire,
    preserveLocalCanvasAfterLockLoss: diagramEditLock.preserveLocalCanvasAfterLockLoss,
  }
}
