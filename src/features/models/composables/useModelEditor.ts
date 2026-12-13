import { computed, markRaw, onScopeDispose, reactive, ref, type ComputedRef, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiGet, apiPost } from '@/composables/useApi'
import { canEditByAccessPermission } from '@/utils/accessPermission'
import { createId } from '@/utils/createId'
import { ownsEditorLease } from '@/api/editorSession'
import {
  createPersonalDraft,
  draftRows,
  remapDraftReferences,
  type DraftStatus,
} from './personalDraft'
import { clonePlainDeep } from '@/utils/clonePlainDeep'
import { paginatedContent } from '@/utils/paginatedResponse'
import type { PaginatedResponse } from '@/types/entities'
import type { DiagramLockStatusResponse } from '@/types/api'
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
  draftDependencies,
  withSharedDependencies,
  listModelDraftChanges,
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
  draftStatus: ComputedRef<DraftStatus>
  editRevision: Ref<number>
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

export const useModelEditor = (userId: () => string | null = () => null): ModelEditorReturn => {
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
  const variants = ref<ModelEditorDraftSnapshot[]>([])
  const conflicts = ref(new Set<string>())
  const checkingVersions = ref(new Set<string>())
  const lockedDraftIds = ref(new Set<string>())
  const personal = ref<ReturnType<typeof createPersonalDraft> | null>(null)
  const pendingLocalWrite = ref(false)
  const draftStatus = computed(() => {
    const status = personal.value?.status ?? ''
    return pendingLocalWrite.value && (status === 'local' || status === 'synced') ? '' : status
  })
  const editRevision = ref(0)
  let draftSince = 0
  let draftOwner: string | null = null
  let draftInterval: ReturnType<typeof setInterval> | null = null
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
    pendingLocalWrite.value = true
    editRevision.value++
    if (!draftSince) draftSince = Date.now()
    dropDraftUntilNextEdit = false
    if (draftSaveTimer !== null) clearTimeout(draftSaveTimer)
    draftSaveTimer = setTimeout(
      () => {
        draftSaveTimer = null
        persistModelDraft()
      },
      Math.min(DRAFT_DEBOUNCE_MS, Math.max(0, draftSince + 1000 - Date.now()))
    )
  }

  const persistModelDraft = (): void => {
    if (draftSaveTimer !== null) {
      clearTimeout(draftSaveTimer)
      draftSaveTimer = null
    }
    draftSince = 0
    pendingLocalWrite.value = false
    if (dropDraftUntilNextEdit || draftOwner !== userId()) return
    const current = model.value
    if (!current) return
    personal.value?.write(createModelEditorDraftSnapshot(state.value, current, modelDirty.value))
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
    const items = variants.value.flatMap((copy, variant) =>
      listModelDraftChanges(copy, baseline)
        .filter(c => !decided.has(modelDraftChangeKey(c)))
        .map(c => ({
          ...c,
          variant,
          source: copy.source,
          savedAt: copy.savedAt,
          staleBase: copy.staleBase,
          modelConflict: conflicts.value.has(`${variant}:${modelDraftChangeKey(c)}`),
          checking: checkingVersions.value.has(modelDraftChangeKey(c)),
        }))
    )
    const counts = new Map<string, number>()
    for (const item of items) {
      const k = modelDraftChangeKey(item)
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
    const needsChoice = (id: string) => (counts.get(id) ?? 0) > 1
    const ambiguous = [...counts.values()].some(n => n > 1)
    const joined = ambiguous
      ? variants.value.map(copy => withSharedDependencies(copy, variants.value))
      : []
    return items.map(c => ({
      ...c,
      instanceCount:
        c.kind === 'diagram'
          ? variants.value[c.variant]?.diagrams.find(row => row.id === c.id)?.parsedAttrs.instances
              .nodes.length
          : undefined,
      dependsOnChoice:
        ambiguous &&
        draftDependencies(joined[c.variant]!, c).some(
          dep => dep !== c && needsChoice(modelDraftChangeKey(dep))
        ),
      conflict: c.modelConflict || !!c.staleBase || needsChoice(modelDraftChangeKey(c)),
      locked: c.kind === 'diagram' && lockedDraftIds.value.has(c.id),
    }))
  })

  const offerModelDraft = (snapshot: ModelEditorDraftSnapshot | null): void => {
    variants.value = snapshot ? [snapshot] : []
    conflicts.value = new Set()
    checkingVersions.value = new Set()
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
      pendingModelDraft.value = null
      draftBaselineModel.value = null
      return
    }
    draftBaselineModel.value = baseline
    pendingModelDraft.value = snapshot
  }

  const settleDraftPrompt = (keys: string[]): void => {
    decidedDraftKeys.value.push(...keys)
    personal.value?.decide(keys)
    dropDraftUntilNextEdit = false
    editRevision.value++
    persistModelDraft()
    const legacy = variants.value.find(v => v.source === 'legacy')
    if (legacy && model.value && personal.value?.status !== 'error') {
      const decided = new Set(decidedDraftKeys.value)
      const rest = {
        ...legacy,
        nodes: legacy.nodes.filter(row => !decided.has(`node:${row.id}`)),
        links: legacy.links.filter(row => !decided.has(`link:${row.id}`)),
        diagrams: legacy.diagrams.filter(row => !decided.has(`diagram:${row.id}`)),
        modelDirty: !decided.has(`model:${model.value.id}`) && legacy.modelDirty !== false,
      }
      if (draftBaselineModel.value && listModelDraftChanges(rest, draftBaselineModel.value).length)
        saveModelEditorDraft(model.value.id, rest)
      else clearModelEditorDraft(model.value.id)
    }
    if (!pendingDraftChanges.value.length) {
      offerModelDraft(null)
    }
  }

  const applyRecovered = (snapshot: ModelEditorDraftSnapshot, change: ModelDraftChange): void => {
    const slice = draftEditorSlice()
    if (!snapshot || !slice || !model.value) return
    const next = restoreDraftChangeInEditor(slice, snapshot, change)
    if (change.kind === 'diagram') {
      const restored = next.diagrams.find(item => item.id === change.id)
      if (!restored) return
      const copy = reactive(restored)
      void copy.parsedAttrs
      state.value.diagrams = next.diagrams.map(item => (item.id === change.id ? copy : item))
    } else if (change.kind === 'model') {
      model.value.name = next.model.name
      model.value.version = next.model.version
      model.value.ownerId = next.model.ownerId
      modelDirty.value = true
    }
  }

  async function checkDraftLocks(id: string) {
    const result = await apiGet<PaginatedResponse<DiagramLockStatusResponse>>(
      `/diagram-locks?modelId=${encodeURIComponent(id)}`
    )
    if (!result.success || id !== model.value?.id) return false
    lockedDraftIds.value = new Set(
      paginatedContent(result.data)
        .filter(l => l.isLocked && !ownsEditorLease(l.diagramId, l.lockEpoch))
        .map(l => l.diagramId)
    )
    return true
  }

  const restoreDraftChange = async (change: ModelDraftChange) => {
    const snapshot = variants.value[change.variant ?? 0]
    if (!snapshot || !model.value || draftOwner !== userId() || change.dependsOnChoice) return
    if (change.checking || checkingVersions.value.has(modelDraftChangeKey(change))) return
    if (change.kind === 'diagram' && change.status !== 'new') {
      if (!(await checkDraftLocks(model.value.id)) || lockedDraftIds.value.has(change.id)) return
    }
    if (
      snapshot !== variants.value[change.variant ?? 0] ||
      decidedDraftKeys.value.includes(modelDraftChangeKey(change))
    )
      return
    const joined = withSharedDependencies(snapshot, variants.value)
    const decided = new Set(decidedDraftKeys.value)
    const required = draftDependencies(joined, change).filter(
      item => !decided.has(modelDraftChangeKey(item))
    )
    // A diagram may bring thousands of temporary nodes. Replace the arrays only once.
    const ids = new Set(required.map(modelDraftChangeKey))
    const nodes = joined.nodes
      .filter(n => ids.has(`node:${n.id}`))
      .map(n => markRaw(clonePlainDeep(n)))
    const links = joined.links
      .filter(l => ids.has(`link:${l.id}`))
      .map(l => markRaw(clonePlainDeep(l)))
    if (nodes.length) {
      state.value.nodes = [...state.value.nodes.filter(n => !ids.has(`node:${n.id}`)), ...nodes]
      nodes.forEach(partialStore.syncLocalNode)
    }
    if (links.length) {
      state.value.links = [...state.value.links.filter(l => !ids.has(`link:${l.id}`)), ...links]
      links.forEach(partialStore.syncLocalLink)
    }
    if (change.kind === 'diagram' || change.kind === 'model') applyRecovered(snapshot, change)
    settleDraftPrompt(required.map(modelDraftChangeKey))
  }

  const discardDraftChange = (change: ModelDraftChange): void => {
    settleDraftPrompt([modelDraftChangeKey(change)])
  }

  const dismissDraftPrompt = (): void => {
    draftPromptDismissed.value = true
  }

  const forgetModelDraft = (): void => {
    dropDraftUntilNextEdit = true
    pendingLocalWrite.value = false
    if (draftSaveTimer !== null) {
      clearTimeout(draftSaveTimer)
      draftSaveTimer = null
    }
    if (model.value && personal.value) {
      personal.value.write({
        schemaVersion: 1,
        savedAt: Date.now(),
        model: model.value,
        nodes: [],
        links: [],
        diagrams: [],
      })
      void personal.value.flush()
    }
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
    if (draftSaveTimer) persistModelDraft()
    loadGeneration++
    if (draftInterval) clearInterval(draftInterval)
    personal.value?.stop()
    disposeSaveErrorTimer()
    scopedReloadBinding = null
  })

  const hasUnsavedChanges = computed(() => {
    // Editor node/link objects are markRaw; flags can change without replacing the array.
    void editRevision.value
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
    if (draftSaveTimer) persistModelDraft()
    personal.value?.stop()
    personal.value = null
    if (draftInterval) clearInterval(draftInterval)
    if (draftSaveTimer) clearTimeout(draftSaveTimer)
    dropDraftUntilNextEdit = false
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
      draftOwner = userId()
      if (draftOwner && canEditByAccessPermission(shell.model)) {
        const drafts = createPersonalDraft(draftOwner, modelId, createId(), () => void recover())
        personal.value = drafts
        async function recover() {
          const modelId = shell.model.id
          const meta = {
            id: modelId,
            name: shell.model.name,
            version: shell.model.version,
            ownerId: shell.model.ownerId,
            updatedAt: shell.model.updatedAt,
          }
          const copies = await drafts.open(meta)
          if (generation !== loadGeneration || draftOwner !== userId()) return
          const legacy = loadModelEditorDraft(modelId)
          if (legacy) copies.push({ ...legacy, source: 'legacy' })
          const available = copies.filter(c => listModelDraftChanges(c, meta).length)
          offerModelDraft(available[0] ?? null)
          if (!available.length) return
          variants.value = available
          // Compare every variant, sharing a single request for an unloaded object.
          // Keep late responses scoped to this offer, even on a same-model resync.
          const pending = checkingVersions.value
          const mismatches = conflicts.value
          const loaded = new Map<string, { updatedAt?: string | null }>([
            [`model:${modelId}`, meta],
          ])
          for (const row of shell.state.nodes) loaded.set(`node:${row.id}`, row)
          for (const row of shell.state.links) loaded.set(`link:${row.id}`, row)
          for (const row of shell.state.diagrams) loaded.set(`diagram:${row.id}`, row)
          const missing = new Map<string, { variant: number; updatedAt?: string | null }[]>()
          available.forEach((copy, variant) => {
            for (const [key, row] of Object.entries(draftRows(copy))) {
              if ('_isNew' in row && row._isNew) continue
              const server = loaded.get(key)
              if (server) {
                if (row.updatedAt && row.updatedAt !== server.updatedAt)
                  mismatches.add(`${variant}:${key}`)
              } else {
                const group = missing.get(key) ?? []
                group.push({ variant, updatedAt: row.updatedAt })
                missing.set(key, group)
              }
            }
          })
          for (const [key, group] of missing) {
            pending.add(key)
            const separator = key.indexOf(':')
            const path = `/${key.slice(0, separator)}s/${encodeURIComponent(key.slice(separator + 1))}`
            void apiGet<{ updatedAt?: string }>(path).then(result => {
              for (const { variant, updatedAt } of group)
                if (!result.success || updatedAt !== result.data.updatedAt)
                  mismatches.add(`${variant}:${key}`)
              pending.delete(key)
            })
          }
          void checkDraftLocks(modelId)
        }
        void recover()
        // Some tree operations mutate markRaw rows directly, bypassing the canvas debounce.
        draftInterval = setInterval(() => {
          if (draftOwner !== userId()) {
            drafts.stop()
            offerModelDraft(null)
            return
          }
          if (hasUnsavedChanges.value && !draftSaveTimer && !isSaving.value) persistModelDraft()
          if (pendingModelDraft.value && !draftPromptDismissed.value) void checkDraftLocks(modelId)
        }, 4000)
      }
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
    const generation = loadGeneration
    const isCurrent = () => generation === loadGeneration && draftOwner === userId()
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
        isCurrent,
        onMetadataSaved: persistModelDraft,
        onIdsRemapped: maps => {
          remapOpenSelection?.(maps)
          personal.value?.remap(maps)
          for (const variant of variants.value) remapDraftReferences(draftRows(variant), maps)
          persistModelDraft()
          editRevision.value++
        },
      })

      if (!isCurrent()) return false
      if (!success) {
        persistModelDraft()
        return false
      }

      partialStore.reconcileMaterializedRows()
      invalidateTraceabilityDiagrams()
      persistModelDraft()
      void personal.value?.flush()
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
    draftStatus,
    editRevision,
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
