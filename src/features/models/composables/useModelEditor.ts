import { computed, markRaw, onScopeDispose, reactive, ref, type ComputedRef, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiPost } from '@/composables/useApi'
import i18n from '@/i18n'
import { useSaveState } from '@/composables/useSaveState'
import type { ModelData } from '@/types/entities'
import type { DiagramResponse } from '@/types/api'
import { createEmptyModelEditorState, type EditorDiagram, type ModelEditorState } from '../types'
import {
  createModelEditorLoadProgressTracker,
  type ModelEditorLoadProgress,
} from '../utils/modelEditorLoadProgress'
import {
  remapOpenIds,
  type BatchConflictItem,
  type DiagramNameVersionConflict,
} from './useModelBatchSave'
import { toEditorDiagram } from './modelEditorMappers'
import {
  loadModelEditorCatalog,
  loadModelEditorShell,
  type ModelEditorLoadCancellationOptions,
} from './modelEditorLoadModel'
import { discardUnsavedModelChanges } from './discardUnsavedModelChanges'
import { executeModelEditorSave } from './modelEditorSaveCoordinator'
import {
  clearModelEditorDraft,
  createModelEditorDraftSnapshot,
  loadModelEditorDraft,
  saveModelEditorDraft,
  type ModelEditorDraftSnapshot,
} from './useModelEditorDraft'
import {
  discardDraftChange as discardDraftChangeInSnapshot,
  listModelDraftChanges,
  mergeUnresolvedDraft,
  modelDraftChangeKey,
  restoreDraftChange as restoreDraftChangeInEditor,
  type DraftEditorSlice,
  type ModelDraftChange,
} from '../utils/modelDraftChanges'
import { useModelBatchConflictResolution } from './useModelBatchConflictResolution'
import { useModelEditorStateHelpers } from './useModelEditorStateHelpers'
import { useModelPartialStore } from './useModelPartialStore'
import { useNotationRelationsAndRulesLoader } from './useNotationRelationsAndRulesLoader'
import {
  addLoadedNotationCatalogIds,
  resetLoadedNotationCatalogIds,
} from './ensureNotationImportCatalog'

function mergeCatalogById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const byId = new Map(existing.map(item => [item.id, item]))
  for (const item of incoming) byId.set(item.id, item)
  return [...byId.values()]
}

export type ScopedReloadBinding = {
  reload: () => Promise<boolean>
  invalidate: () => void
}

type ModelEditorReturn = {
  model: Ref<ModelData | null>
  state: Ref<ModelEditorState>
  isLoading: Ref<boolean>
  loadProgress: Ref<ModelEditorLoadProgress | null>
  errorMessage: Ref<string | null>
  catalogLoadWarning: Ref<string | null>
  retryCatalogLoad: () => Promise<void>
  /** Catalog completion gate for default-aware live materialization. */
  catalogReady: Ref<boolean>
  /** true, если менялись метаданные модели (имя/версия/attrs) без сохранения */
  modelDirty: Ref<boolean>
  modelInitialName: Ref<string>
  isSaving: Ref<boolean>
  saveError: Ref<string | null>
  saveSuccess: Ref<boolean>
  saveProgress: Ref<string>
  hasUnsavedChanges: ComputedRef<boolean>
  loadModel: () => Promise<void>
  /** Bind the scoped partial reload used by conflict/discard fallbacks. */
  assignScopedReload: (binding: ScopedReloadBinding | null) => void
  /** Discard local dirty/new/deleted edits without a full model reload. */
  discardUnsavedChanges: () => Promise<boolean>
  /** Wait until notation components/relations/types are applied (diagram open). */
  whenCatalogReady: () => Promise<void>
  /** Wait until nonblocking catalog work finished. */
  whenBackgroundReady: () => Promise<void>
  /** Becomes true once model metadata, root children and slim diagrams form a usable shell. */
  initialSnapshotReady: Ref<boolean>
  saveChanges: () => Promise<boolean>
  /** После batch-save подменяет открытые id на серверные, чтобы диаграмма не закрылась. */
  bindOpenSelectionRemap: (
    read: () => { diagramId: string | null; nodeId: string | null; modelNodeIds: readonly string[] },
    write: (next: { diagramId: string | null; nodeId: string | null; modelNodeIds: string[] }) => void
  ) => void
  /** Show saving toast before heavy pre-save work (flush/validate). */
  startSave: () => void
  finishSave: () => void
  markNodeDirty: (id: string) => void
  markLinkDirty: (id: string) => void
  markDiagramDirty: (id: string) => void
  traceabilityDiagramRevision: Ref<number>
  invalidateTraceabilityDiagrams: () => void
  markModelDirty: () => void
  renameModel: (nextName: string) => string | null
  handleBack: () => void
  createDiagramBaseline: (diagramId: string) => Promise<EditorDiagram | null>
  ensureNotationRelationsAndRules: (
    notationId: string,
    options?: { force?: boolean }
  ) => Promise<void>
  isNotationRelationsAndRulesLoading: (notationId: string | null | undefined) => boolean
  /** Конфликт версий при batch-save (409); null если нет */
  batchSaveConflict: Ref<BatchConflictItem[] | null>
  diagramNameVersionConflict: Ref<DiagramNameVersionConflict | null>
  resolveDiagramTrashBump: () => Promise<boolean>
  resolveDiagramTrashReplace: () => Promise<boolean>
  dismissDiagramNameVersionConflict: () => void
  /** Подтянуть модель с сервера и закрыть диалог конфликта */
  resolveBatchSaveReload: () => Promise<void>
  /** Повторить сохранение с force=true (перезаписать сервер) */
  resolveBatchSaveOverwrite: () => Promise<boolean>
  /** Закрыть диалог конфликта без действия */
  dismissBatchSaveConflict: () => void
  /** Локальный черновик модели, который можно восстановить (null если нет) */
  pendingModelDraft: Ref<ModelEditorDraftSnapshot | null>
  /** Объекты черновика, по которым ещё не выбрано «вернуть» или «сервер» */
  pendingDraftChanges: ComputedRef<ModelDraftChange[]>
  draftPromptDismissed: Ref<boolean>
  restoreDraftChange: (change: ModelDraftChange) => void
  discardDraftChange: (change: ModelDraftChange) => void
  dismissDraftPrompt: () => void
  forgetModelDraft: () => void
  offerModelDraft: (snapshot: ModelEditorDraftSnapshot | null) => void
  /** Запланировать (дебаунс) запись черновика — используется при прямых правках холста */
  scheduleDraftSave: () => void
  /** Синхронно записать черновик (beforeunload/pagehide), отменяя pending-таймер */
  persistModelDraft: () => void
  partialStore: ReturnType<typeof useModelPartialStore>
}

export const useModelEditor = (): ModelEditorReturn => {
  const route = useRoute()
  const router = useRouter()

  const model = ref<ModelData | null>(null)
  const state = ref<ModelEditorState>(createEmptyModelEditorState())
  const isLoading = ref(true)
  const loadProgress = ref<ModelEditorLoadProgress | null>(null)
  const initialSnapshotReady = ref(false)
  const errorMessage = ref<string | null>(null)
  const catalogLoadWarning = ref<string | null>(null)
  const catalogReady = ref(true)
  const { isSaving, saveError, saveSuccess, saveProgress, startSave, completeSave, finishSave } =
    useSaveState()
  const pendingForceBatch = ref(false)
  const batchSaveConflict = ref<BatchConflictItem[] | null>(null)
  const diagramNameVersionConflict = ref<DiagramNameVersionConflict | null>(null)
  const modelDirty = ref(false)
  const modelInitialName = ref('')
  const modelCatalog = ref<ModelData[]>([])
  /** Локальный черновик открытой модели (localStorage), который предлагается восстановить. */
  const pendingModelDraft = ref<ModelEditorDraftSnapshot | null>(null)
  /** Метаданные модели с сервера на момент показа диалога. Не меняются при частичном восстановлении. */
  const draftBaselineModel = ref<Pick<
    DraftEditorSlice['model'],
    'name' | 'version' | 'ownerId'
  > | null>(null)
  const decidedDraftKeys = ref<string[]>([])
  const draftPromptDismissed = ref(false)
  let draftSaveTimer: ReturnType<typeof setTimeout> | null = null
  /** Пока true, отложенная запись не должна вернуть черновик после явного отказа. */
  let dropDraftUntilNextEdit = false
  const DRAFT_DEBOUNCE_MS = 800
  const partialStore = useModelPartialStore(state)
  const traceabilityDiagramRevision = ref(0)
  const invalidateTraceabilityDiagrams = (): void => {
    traceabilityDiagramRevision.value += 1
  }
  let catalogReadyPromise: Promise<void> = Promise.resolve()
  let backgroundReadyPromise: Promise<void> = Promise.resolve()
  let loadGeneration = 0
  /** Guards concurrent save pipeline; separate from isSaving so UI can start early. */
  let saveOperationActive = false
  let scopedReloadBinding: ScopedReloadBinding | null = null
  const assignScopedReload = (binding: ScopedReloadBinding | null): void => {
    scopedReloadBinding = binding
  }

  const {
    ensureNotationRelationsAndRules,
    isNotationRelationsAndRulesLoading,
    resetLoadedNotationIds,
  } = useNotationRelationsAndRulesLoader(state)
  const {
    markNodeDirty: markNodeDirtyInState,
    markLinkDirty: markLinkDirtyInState,
    markDiagramDirty: markDiagramDirtyInState,
    markModelDirty: markModelDirtyInState,
    renameModel: renameModelInState,
    scheduleSaveErrorClear,
    disposeSaveErrorTimer,
  } = useModelEditorStateHelpers({
    state,
    model,
    modelDirty,
    modelInitialName,
    modelCatalog,
    saveError,
  })

  const scheduleDraftSave = (): void => {
    if (!model.value) return
    dropDraftUntilNextEdit = false
    if (draftSaveTimer !== null) clearTimeout(draftSaveTimer)
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null
      persistModelDraft()
    }, DRAFT_DEBOUNCE_MS)
  }

  const persistModelDraft = (): void => {
    if (draftSaveTimer !== null) {
      clearTimeout(draftSaveTimer)
      draftSaveTimer = null
    }
    if (dropDraftUntilNextEdit) return
    const current = model.value
    if (!current) return
    const base = createModelEditorDraftSnapshot(state.value, current)
    const pending = pendingModelDraft.value
    const baseline = draftBaselineModel.value
    if (pending && baseline) {
      const decided = new Set(decidedDraftKeys.value)
      const unresolved = listModelDraftChanges(pending, baseline).filter(
        change => !decided.has(modelDraftChangeKey(change))
      )
      if (unresolved.length > 0) {
        const merged = mergeUnresolvedDraft(base, pending, unresolved, modelDirty.value)
        saveModelEditorDraft(current.id, merged)
        pendingModelDraft.value = merged
        return
      }
    }
    saveModelEditorDraft(current.id, base)
  }

  const draftEditorSlice = (): DraftEditorSlice | null => {
    const current = model.value
    if (!current) return null
    return {
      nodes: state.value.nodes,
      links: state.value.links,
      diagrams: state.value.diagrams,
      model: {
        id: current.id,
        name: current.name,
        version: current.version,
        ownerId: current.ownerId,
      },
    }
  }

  const pendingDraftChanges = computed(() => {
    const snapshot = pendingModelDraft.value
    const baseline = draftBaselineModel.value
    if (!snapshot || !baseline) return []
    const decided = new Set(decidedDraftKeys.value)
    return listModelDraftChanges(snapshot, baseline).filter(
      change => !decided.has(modelDraftChangeKey(change))
    )
  })

  const offerModelDraft = (snapshot: ModelEditorDraftSnapshot | null): void => {
    decidedDraftKeys.value = []
    draftPromptDismissed.value = false
    if (!snapshot || !model.value) {
      pendingModelDraft.value = null
      draftBaselineModel.value = null
      return
    }
    const baseline = {
      name: model.value.name,
      version: model.value.version,
      ownerId: model.value.ownerId,
    }
    if (listModelDraftChanges(snapshot, baseline).length === 0) {
      clearModelEditorDraft(snapshot.model.id)
      pendingModelDraft.value = null
      draftBaselineModel.value = null
      return
    }
    draftBaselineModel.value = baseline
    pendingModelDraft.value = snapshot
  }

  const settleDraftPrompt = (): void => {
    const snapshot = pendingModelDraft.value
    const baseline = draftBaselineModel.value
    if (!snapshot || !baseline) {
      pendingModelDraft.value = null
      return
    }
    if (pendingDraftChanges.value.length > 0) {
      saveModelEditorDraft(snapshot.model.id, snapshot)
      return
    }
    if (listModelDraftChanges(snapshot, baseline).length > 0) {
      saveModelEditorDraft(snapshot.model.id, snapshot)
    } else {
      clearModelEditorDraft(snapshot.model.id)
    }
    pendingModelDraft.value = null
    draftBaselineModel.value = null
    decidedDraftKeys.value = []
    draftPromptDismissed.value = false
  }

  const restoreDraftChange = (change: ModelDraftChange): void => {
    const snapshot = pendingModelDraft.value
    const slice = draftEditorSlice()
    if (!snapshot || !slice || !model.value) return
    const next = restoreDraftChangeInEditor(slice, snapshot, change)
    if (change.kind === 'node') {
      const restored = next.nodes.find(item => item.id === change.id)
      if (!restored) return
      const copy = markRaw(restored)
      state.value.nodes = next.nodes.map(item => (item.id === change.id ? copy : item))
      partialStore.syncLocalNode(copy)
    } else if (change.kind === 'link') {
      const restored = next.links.find(item => item.id === change.id)
      if (!restored) return
      const copy = markRaw(restored)
      state.value.links = next.links.map(item => (item.id === change.id ? copy : item))
      partialStore.syncLocalLink(copy)
    } else if (change.kind === 'diagram') {
      const restored = next.diagrams.find(item => item.id === change.id)
      if (!restored) return
      const copy = reactive(restored)
      void copy.parsedAttrs
      state.value.diagrams = next.diagrams.map(item => (item.id === change.id ? copy : item))
    } else {
      model.value.name = next.model.name
      model.value.version = next.model.version
      model.value.ownerId = next.model.ownerId
      modelInitialName.value = next.model.name
      modelDirty.value = true
    }
    decidedDraftKeys.value = [...decidedDraftKeys.value, modelDraftChangeKey(change)]
    settleDraftPrompt()
  }

  const discardDraftChange = (change: ModelDraftChange): void => {
    const snapshot = pendingModelDraft.value
    const slice = draftEditorSlice()
    if (!snapshot || !slice) return
    pendingModelDraft.value = discardDraftChangeInSnapshot(snapshot, slice, change)
    decidedDraftKeys.value = [...decidedDraftKeys.value, modelDraftChangeKey(change)]
    settleDraftPrompt()
  }

  const dismissDraftPrompt = (): void => {
    draftPromptDismissed.value = true
  }

  const forgetModelDraft = (): void => {
    dropDraftUntilNextEdit = true
    if (draftSaveTimer !== null) {
      clearTimeout(draftSaveTimer)
      draftSaveTimer = null
    }
    const modelId = model.value?.id ?? pendingModelDraft.value?.model.id
    if (modelId) clearModelEditorDraft(modelId)
    pendingModelDraft.value = null
    draftBaselineModel.value = null
    decidedDraftKeys.value = []
    draftPromptDismissed.value = false
  }

  const markNodeDirty = (id: string): void => {
    markNodeDirtyInState(id)
    const node = state.value.nodes.find(item => item.id === id)
    if (node) partialStore.syncLocalNode(node)
    scheduleDraftSave()
  }

  const markLinkDirty = (id: string): void => {
    markLinkDirtyInState(id)
    const link = state.value.links.find(item => item.id === id)
    if (link) partialStore.syncLocalLink(link)
    scheduleDraftSave()
  }

  const markDiagramDirty = (id: string): void => {
    markDiagramDirtyInState(id)
    scheduleDraftSave()
  }

  const markModelDirty = (): void => {
    markModelDirtyInState()
    scheduleDraftSave()
  }

  const renameModel = (nextName: string): string | null => {
    const result = renameModelInState(nextName)
    scheduleDraftSave()
    return result
  }

  onScopeDispose(() => {
    disposeSaveErrorTimer()
    scopedReloadBinding = null
  })

  const hasUnsavedChanges = computed(() => {
    const hasDirtyNodes = state.value.nodes.some(
      item => item._isNew || item._isDirty || item._isDeleted
    )
    const hasDirtyLinks = state.value.links.some(
      item => item._isNew || item._isDirty || item._isDeleted
    )
    const hasDirtyDiagrams = state.value.diagrams.some(
      item => item._isNew || item._isDirty || item._isDeleted
    )
    return modelDirty.value || hasDirtyNodes || hasDirtyLinks || hasDirtyDiagrams
  })

  const whenCatalogReady = (): Promise<void> => catalogReadyPromise
  const whenBackgroundReady = (): Promise<void> => backgroundReadyPromise
  const isLoadSessionActive = (generation: number, modelId: string): boolean =>
    generation === loadGeneration && route.params.id === modelId
  const applyCatalog = (
    catalog: Awaited<ReturnType<typeof loadModelEditorCatalog>>,
    notationIds: string[]
  ): void => {
    const catalogNotationIds = new Set(notationIds)
    const keptComponents =
      catalogNotationIds.size === 0
        ? state.value.components
        : state.value.components.filter(item => !catalogNotationIds.has(item.notationId))
    const keptRelations =
      catalogNotationIds.size === 0
        ? state.value.relations
        : state.value.relations.filter(item => !catalogNotationIds.has(item.notationId))
    const replacedRelationIds = new Set(
      state.value.relations
        .filter(item => catalogNotationIds.has(item.notationId))
        .map(item => item.id)
    )
    const keptRelationRules =
      catalogNotationIds.size === 0
        ? state.value.relationRules
        : state.value.relationRules.filter(rule => !replacedRelationIds.has(rule.relationId))
    modelCatalog.value = catalog.modelCatalog
    state.value = {
      ...state.value,
      notations: catalog.notations,
      nodeTypes: mergeCatalogById(state.value.nodeTypes, catalog.nodeTypes),
      linkTypes: mergeCatalogById(state.value.linkTypes, catalog.linkTypes),
      components: mergeCatalogById(keptComponents, catalog.components),
      relations: mergeCatalogById(keptRelations, catalog.relations),
      relationRules: mergeCatalogById(keptRelationRules, catalog.relationRules),
    }
    resetLoadedNotationIds(notationIds)
    addLoadedNotationCatalogIds(notationIds)
  }
  const loadCatalogForSession = async (
    modelId: string,
    generation: number,
    notationIds: string[],
    cancellation?: ModelEditorLoadCancellationOptions
  ): Promise<boolean> => {
    catalogLoadWarning.value = null
    try {
      const catalog = await loadModelEditorCatalog(modelId, notationIds, cancellation)
      if (!isLoadSessionActive(generation, modelId)) return false
      applyCatalog(catalog, notationIds)
      return true
    } catch (error) {
      if (isLoadSessionActive(generation, modelId)) {
        catalogLoadWarning.value =
          error instanceof Error ? error.message : 'Не удалось догрузить каталог модели.'
      }
      return false
    }
  }
  const retryCatalogLoad = async (): Promise<void> => {
    const modelId = route.params.id
    if (typeof modelId !== 'string') return
    const generation = loadGeneration
    catalogReady.value = false
    const notationIds = Array.from(
      new Set(state.value.diagrams.map(diagram => diagram.notationId).filter(Boolean))
    )
    const applied = await loadCatalogForSession(modelId, generation, notationIds, {
      isCancelled: () => !isLoadSessionActive(generation, modelId),
    })
    if (isLoadSessionActive(generation, modelId)) catalogReady.value = applied
  }
  const markBackgroundReady = (resolve: () => void, generation: number, modelId: string): void => {
    resolve()
    if (isLoadSessionActive(generation, modelId)) {
      initialSnapshotReady.value = true
    }
  }
  const modelTreeRootNodeId = (attrs: string | null | undefined): string | null => {
    if (!attrs) return null
    try {
      const value = (JSON.parse(attrs) as Record<string, unknown>).treeRootNodeId
      return typeof value === 'string' && value.trim() ? value : null
    } catch {
      return null
    }
  }

  const loadModel = async (): Promise<void> => {
    scopedReloadBinding?.invalidate()
    const generation = ++loadGeneration
    let resolveCatalogReady: () => void = () => undefined
    let resolveBackgroundReady: () => void = () => undefined
    catalogReadyPromise = new Promise<void>(resolve => {
      resolveCatalogReady = resolve
    })
    backgroundReadyPromise = new Promise<void>(resolve => {
      resolveBackgroundReady = resolve
    })
    const modelId = route.params.id
    if (!modelId || typeof modelId !== 'string') {
      loadProgress.value = null
      errorMessage.value = String(i18n.global.t('models.scopedReloadModelMissing'))
      isLoading.value = false
      initialSnapshotReady.value = true
      catalogReady.value = false
      resolveCatalogReady()
      resolveBackgroundReady()
      return
    }

    isLoading.value = true
    initialSnapshotReady.value = false
    catalogReady.value = false
    errorMessage.value = null
    catalogLoadWarning.value = null
    offerModelDraft(null)
    // Cancel child-page requests from the previous load before starting a new shell.
    partialStore.resetPartialScopes(modelId)
    const progressTracker = createModelEditorLoadProgressTracker({ generation, modelId })
    loadProgress.value = progressTracker.current()
    let notationIds: string[]
    const cancellation = {
      isCancelled: () => !isLoadSessionActive(generation, modelId),
      onProgress: (event: Parameters<typeof progressTracker.update>[0]) => {
        if (!isLoadSessionActive(generation, modelId)) return
        loadProgress.value = progressTracker.update(event)
      },
    }
    const settleStaleSession = (): void => {
      resolveCatalogReady()
      markBackgroundReady(resolveBackgroundReady, generation, modelId)
    }

    try {
      // Critical path: tree + diagram list (without heavy diagram attrs).
      const shell = await loadModelEditorShell(modelId, cancellation)
      if (!isLoadSessionActive(generation, modelId)) {
        settleStaleSession()
        return
      }

      model.value = shell.model
      modelInitialName.value = shell.model.name
      modelDirty.value = false
      modelCatalog.value = shell.modelCatalog
      notationIds = shell.loadedNotationIds
      // Relations/rules are not loaded yet — do not mark notations as ready.
      resetLoadedNotationIds([])
      resetLoadedNotationCatalogIds([])
      state.value = shell.state
      offerModelDraft(loadModelEditorDraft(modelId))
      partialStore.resetPartialScopes(modelId, {
        scope: { kind: 'root' },
        page: shell.rootChildrenPage,
        rootParentNodeId: modelTreeRootNodeId(shell.model.attrs),
      })
      isLoading.value = false
      // A usable initial snapshot is model metadata + root tree page + slim diagrams.
      // Catalog is independent; graph entities are loaded only for the active diagram.
      initialSnapshotReady.value = true
      progressTracker.setBlocking(false)
      loadProgress.value = progressTracker.current()
      // Let Vue paint the tree and handle expand clicks before catalog/links work.
      await new Promise<void>(resolve => {
        setTimeout(resolve, 0)
      })
      if (!isLoadSessionActive(generation, modelId)) {
        settleStaleSession()
        return
      }
    } catch (error) {
      if (!isLoadSessionActive(generation, modelId)) {
        settleStaleSession()
        return
      }
      errorMessage.value =
        error instanceof Error ? error.message : String(i18n.global.t('models.scopedReloadFailed'))
      isLoading.value = false
      loadProgress.value = null
      resolveCatalogReady()
      catalogReady.value = false
      markBackgroundReady(resolveBackgroundReady, generation, modelId)
      return
    }

    let catalogApplied = false
    await (async (): Promise<void> => {
      try {
        catalogApplied = await loadCatalogForSession(modelId, generation, notationIds, cancellation)
      } finally {
        resolveCatalogReady()
        if (isLoadSessionActive(generation, modelId)) catalogReady.value = catalogApplied
        markBackgroundReady(resolveBackgroundReady, generation, modelId)
      }
    })()
    if (isLoadSessionActive(generation, modelId)) {
      loadProgress.value = progressTracker.update({ kind: 'complete' })
    }
  }

  const reloadEditorState = async (): Promise<boolean> => {
    if (scopedReloadBinding) {
      return scopedReloadBinding.reload()
    }
    await loadModel()
    return !errorMessage.value
  }

  let remapOpenSelection:
    | ((maps: {
        nodeIdMap: Record<string, string>
        linkIdMap: Record<string, string>
        diagramIdMap: Record<string, string>
      }) => void)
    | null = null

  const bindOpenSelectionRemap = (
    read: () => {
      diagramId: string | null
      nodeId: string | null
      modelNodeIds: readonly string[]
    },
    write: (next: {
      diagramId: string | null
      nodeId: string | null
      modelNodeIds: string[]
    }) => void
  ): void => {
    remapOpenSelection = maps => write(remapOpenIds(read(), maps))
  }

  const saveChanges = async (): Promise<boolean> => {
    if (!model.value) return false
    if (saveOperationActive) return false
    saveOperationActive = true
    if (!isSaving.value) startSave()
    batchSaveConflict.value = null
    diagramNameVersionConflict.value = null

    try {
      const success = await executeModelEditorSave({
        model,
        modelDirty,
        modelInitialName,
        modelCatalog,
        state,
        pendingForceBatch,
        batchSaveConflict,
        diagramNameVersionConflict,
        saveError,
        remoteCascadeConflictLinkIds: partialStore.store.remoteCascadeConflictLinkIds,
        onProgress: (msg: string) => {
          saveProgress.value = msg
        },
        scheduleSaveErrorClear,
        onIdsRemapped: maps => remapOpenSelection?.(maps),
      })

      if (!success) {
        return false
      }

      partialStore.reconcileMaterializedRows()
      invalidateTraceabilityDiagrams()
      if (model.value) {
        clearModelEditorDraft(model.value.id)
        pendingModelDraft.value = null
        draftBaselineModel.value = null
        decidedDraftKeys.value = []
        draftPromptDismissed.value = false
      }
      completeSave(2500)
      return true
    } finally {
      finishSave()
      saveOperationActive = false
    }
  }

  const discardUnsavedChanges = async (): Promise<boolean> => {
    dropDraftUntilNextEdit = true
    if (draftSaveTimer !== null) {
      clearTimeout(draftSaveTimer)
      draftSaveTimer = null
    }
    const result = await discardUnsavedModelChanges({
      state: state.value,
      model: model.value,
      modelDirty: modelDirty.value,
      onModelRestored: restored => {
        model.value = restored
        modelInitialName.value = restored.name
        modelDirty.value = false
      },
    })
    if (result.ok) {
      partialStore.reconcileMaterializedRows()
      if (modelDirty.value) modelDirty.value = false
      forgetModelDraft()
      return true
    }
    // Fallback for point-restore failures: scoped partial reset, not a full collection load.
    forgetModelDraft()
    const reloaded = await reloadEditorState()
    if (!reloaded) {
      dropDraftUntilNextEdit = false
      persistModelDraft()
    }
    return reloaded
  }

  const handleBack = () => {
    router.push({ name: 'models' })
  }

  const createDiagramBaseline = async (diagramId: string): Promise<EditorDiagram | null> => {
    const result = await apiPost<DiagramResponse>(`/diagrams/${diagramId}/baseline`, {})
    if (!result.success) return null
    const editorDiagram = toEditorDiagram(result.data)
    state.value.diagrams = [...state.value.diagrams, editorDiagram]
    return editorDiagram
  }

  const applyDiagramNameVersionBump = (): boolean => {
    const conflict = diagramNameVersionConflict.value
    if (!conflict?.suggestedVersion) return false
    for (const diagram of state.value.diagrams) {
      if (
        diagram._isNew &&
        !diagram._isDeleted &&
        diagram.name === conflict.name &&
        diagram.version === conflict.version
      ) {
        diagram.version = conflict.suggestedVersion
        delete diagram._replaceDeletedId
      }
    }
    diagramNameVersionConflict.value = null
    return true
  }

  const applyDiagramNameVersionReplace = (): boolean => {
    const conflict = diagramNameVersionConflict.value
    if (!conflict?.deletedDiagramId) return false
    for (const diagram of state.value.diagrams) {
      if (
        diagram._isNew &&
        !diagram._isDeleted &&
        diagram.name === conflict.name &&
        diagram.version === conflict.version
      ) {
        diagram._replaceDeletedId = conflict.deletedDiagramId
      }
    }
    diagramNameVersionConflict.value = null
    return true
  }

  const resolveDiagramTrashBump = async (): Promise<boolean> => {
    if (!applyDiagramNameVersionBump()) return false
    return saveChanges()
  }

  const resolveDiagramTrashReplace = async (): Promise<boolean> => {
    if (!applyDiagramNameVersionReplace()) return false
    return saveChanges()
  }

  const dismissDiagramNameVersionConflict = (): void => {
    diagramNameVersionConflict.value = null
  }

  const { resolveBatchSaveReload, resolveBatchSaveOverwrite, dismissBatchSaveConflict } =
    useModelBatchConflictResolution({
      state,
      batchSaveConflict,
      saveError,
      scheduleSaveErrorClear,
      pendingForceBatch,
      loadModel: reloadEditorState,
      saveChanges,
    })

  return {
    model,
    state,
    isLoading,
    loadProgress,
    initialSnapshotReady,
    errorMessage,
    catalogLoadWarning,
    retryCatalogLoad,
    catalogReady,
    modelDirty,
    modelInitialName,
    isSaving,
    saveError,
    saveSuccess,
    saveProgress,
    hasUnsavedChanges,
    loadModel,
    assignScopedReload,
    discardUnsavedChanges,
    whenCatalogReady,
    whenBackgroundReady,
    saveChanges,
    bindOpenSelectionRemap,
    startSave,
    finishSave,
    markNodeDirty,
    markLinkDirty,
    markDiagramDirty,
    traceabilityDiagramRevision,
    invalidateTraceabilityDiagrams,
    markModelDirty,
    renameModel,
    handleBack,
    createDiagramBaseline,
    ensureNotationRelationsAndRules,
    isNotationRelationsAndRulesLoading,
    batchSaveConflict,
    diagramNameVersionConflict,
    resolveDiagramTrashBump,
    resolveDiagramTrashReplace,
    dismissDiagramNameVersionConflict,
    resolveBatchSaveReload,
    resolveBatchSaveOverwrite,
    dismissBatchSaveConflict,
    pendingModelDraft,
    pendingDraftChanges,
    draftPromptDismissed,
    restoreDraftChange,
    discardDraftChange,
    dismissDraftPrompt,
    forgetModelDraft,
    offerModelDraft,
    scheduleDraftSave,
    persistModelDraft,
    partialStore,
  }
}
