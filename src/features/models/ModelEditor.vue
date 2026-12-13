<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { apiGet, uploadDiagramSvg } from '@/composables/useApi'
import MainLayout from '@/layouts/MainLayout.vue'
import ConfirmModal from '@/components/modals/ConfirmModal.vue'
import UnsavedChangesModal from '@/components/modals/UnsavedChangesModal.vue'
import ShareAccessModal from '@/components/modals/ShareAccessModal.vue'
import ChoiceListModal from './components/modals/ChoiceListModal.vue'
import CreateDiagramModal from './components/modals/CreateDiagramModal.vue'
import CreateNodeModal from './components/modals/CreateNodeModal.vue'
import DiagramJsonModal from './components/modals/DiagramJsonModal.vue'
import DiagramTrashConflictModal from './components/modals/DiagramTrashConflictModal.vue'
import LinkDeleteModal from './components/modals/LinkDeleteModal.vue'
import MigrateNotationModal from './components/modals/MigrateNotationModal.vue'
import NoteEditorModal from './components/modals/NoteEditorModal.vue'
import OefImportReportModal from './components/modals/OefImportReportModal.vue'
import DiagramImageShareModal from './components/DiagramImageShareModal.vue'
import ModelDraftRestoreModal from './components/ModelDraftRestoreModal.vue'
import type { ModelDraftChange } from './utils/modelDraftChanges'
import { modelDraftChangeKey } from './utils/modelDraftChanges'
import { SvgExporter, DiagramRenderer, InteractionManager } from '@ngroznykh/papirus'
import {
  createId,
  hasEligibleNotationComponent,
  resolveComponentByNodeType,
  resolveRelationByLinkType,
  type DiagramAttrs,
} from './modelAttrs'
import { isPasteableNodeType, uniquePasteName } from './composables/useNodeClipboard'
import { createLocalNodeFor } from './composables/useModelTreeOperations'
import { useModelEditorDiagramMeta } from './composables/useModelEditorDiagramMeta'
import { hiddenNodeTypeIds, isNodeHiddenInTree } from './utils/treeVisibility'
import { localEditorNodePath } from './utils/localEditorNodePath'
import type {
  EditorGraphNeighbor,
  EditorLink,
  ModelPartialRequestGuard,
  TraceabilityBranchQuery,
  TraceabilityNeighborRef,
} from './types'
import {
  useModelBatchConflictUi,
  useDiagramScope,
  isDiagramOnlyEdgeModelLinkId,
  useModelDiagramConnections,
  useModelDiagramInstances,
  useModelDiagramExport,
  useModelEditor,
  useDetachedModelSnapshot,
  useModelScopedReload,
  prepareModelSaveValidation,
  useModelEditorSync,
  useLazyTreeSearch,
  useModelSelection,
  useModelToolbarState,
  useModelTreeOperations,
  useModelVersionDiff,
  useDiagramNotationMigration,
  useNotationVersionBanner,
  useNoteEditor,
  useOefImport,
  ensureNotationImportCatalog,
} from './composables'
import {
  selectedDiagramQueryMatches,
  withSelectedDiagramQuery,
} from './utils/modelEditorDiagramLink'
import { useModelEditorEntityDelete } from './composables/useModelEditorEntityDelete'
import { collectNodeDiagramUsage } from './composables/useNodeDiagramUsage'
import { useModelEditorScriptRun } from './composables/useModelEditorScriptRun'
import { useModelEditorProperties } from './composables/useModelEditorProperties'
import {
  applySaveAuditFix,
  runModelSaveAudit,
  type SaveAuditFix,
  type SaveAuditIssue,
} from './utils/saveAudit'
import { createModelEditorDraftSnapshot } from './composables/useModelEditorDraft'
import { useModelEditorElementStyle } from './composables/useModelEditorElementStyle'
import { useModelEditorToolbarActions } from './composables/useModelEditorToolbarActions'
import { useNodeClipboard } from './composables/useNodeClipboard'
import { syncLinkEndpointsFromDiagram } from './utils/syncLinkEndpointsFromDiagram'
import {
  isContainerInstance,
  isDiagramContainerModelNodeId,
  isDiagramNoteModelNodeId as isDiagramNoteModelNodeIdHelper,
  isEdgeAnchorInstance,
  isEdgeAnchorModelNodeId,
} from './utils/diagramOnlyInstances'
import { canvasModelNodeIds, orphanedUntypedNodeIds } from './utils/orphanedDiagramOnlyNodes'
import { getDiagramScopedLinkValues } from './utils/diagramScopedProperties'
import { useAuth } from '@/composables/useAuth'
import { useFeatureGrants } from '@/composables/useFeatureGrants'
import { usePermissions } from '@/composables/usePermissions'
import { useCanShare } from '@/composables/useCanShare'
import { canEditByAccessPermission } from '@/utils/accessPermission'
import ModelEditorHeader from './components/ModelEditorHeader.vue'
import ModelMainPanelLayout from './layout/ModelMainPanelLayout.vue'
import ModelTreePalettePanel from './components/ModelTreePalettePanel.vue'
import ModelDiagramCanvas from './components/ModelDiagramCanvas.vue'
import { commitEdgeTemplatePropertyChanges } from './utils/edgeTemplatePropertiesCommit'
import { expandStylePanel } from './utils/expandStylePanel'
import ModelDiagramScopeStatus from './components/ModelDiagramScopeStatus.vue'
import LayoutPreviewModal from './components/LayoutPreviewModal.vue'
import LinkReuseModal from './components/LinkReuseModal.vue'
import ModelPropertiesPanel from './components/ModelPropertiesPanel.vue'
import ModelTraceabilityPanel from './components/ModelTraceabilityPanel.vue'
import CommentsPanel from '@/features/comments/components/CommentsPanel.vue'
import { useComments } from '@/features/comments/useComments'
import ModelImportWizard from './components/ModelImportWizard.vue'
import ModelEditorLoadProgress from './components/ModelEditorLoadProgress.vue'
import RemoteCascadeConflictNotice from './components/RemoteCascadeConflictNotice.vue'
import GranularSyncErrorNotice from './components/GranularSyncErrorNotice.vue'
import DiagramCopyWizard from './components/DiagramCopyWizard.vue'
import { parseEntityAttrs } from '@/domain/attrs/notationAttrs'
import { hasSystemBooleanDefault } from '@/domain/attrs/systemBooleanProperty'
import { listBoundaryLinksToGuest } from './utils/boundaryAttach'
import NodeStylePanel from '@/features/diagram-style/components/NodeStylePanel.vue'
import CompositeStylePanel from '@/features/diagram-style/components/composite/CompositeStylePanel.vue'
import TabPanel from '@/components/layout/TabPanel.vue'
import DocumentEditorModal from '@/components/modals/DocumentEditorModal.vue'
import ModelVersionDiffModal from './components/ModelVersionDiffModal.vue'
import BatchSaveConflictModal from './components/BatchSaveConflictModal.vue'
import SaveAuditModal from './components/SaveAuditModal.vue'
import SaveToast from '@/components/ui/SaveToast.vue'
import { compareVersions } from '@/utils/version'
import { clonePlainDeep } from '@/utils/clonePlainDeep'
import { useDiagramIntegrityHighlight } from './composables/useDiagramIntegrityHighlight'
import { groupIntegrityMarkers } from './utils/integrityMarkers'
import {
  dedupeIntegrityInstance,
  realignIntegrityEdge,
  removeIntegrityEdge,
  removeIntegrityNode,
} from './utils/diagramIntegrityRepair'
import {
  canOfferIntegrityRepair,
  integrityCopy,
  integrityRepairKind,
  type IntegrityRepairKind,
} from '@/features/models-validation/diagramIntegrityCopy'
import { createDiagramHistoryBatcher } from './composables/useDiagramHistoryBatcher'
import { appendDiagramCaption } from '@/utils/diagramSvgCaption'
import ValidationScriptsRunModal from '@/features/validation-scripts/components/ValidationScriptsRunModal.vue'
import { downloadModelPackage } from './composables/useModelPackage'
import type {
  DiagramReferenceResponse,
  LinkResponse,
  ModelSearchHit,
  NodeResponse,
  RelationResponse,
} from '@/types/api'
import { resolveTraceabilityDiagramReferences as resolveLocalDiagramReferences } from './utils/traceabilityDiagramReferences'
import { useWikiDocuments } from '@/composables/useWikiDocuments'
import { useDocumentModal } from './composables'
import {
  ensureAllDiagramAttrsLoaded,
  ensureDiagramAttrsLoaded,
} from './composables/ensureDiagramAttrs'
import {
  focusRouteDiagramTree,
  useModelEditorRouteNavigation,
} from './composables/useModelEditorRouteNavigation'
import type { LazyTreeSearchSelection } from './composables/useLazyTreeSearch'
import { applyLocalModelDelta } from './utils/applyLocalModelDelta'
import { applyDefaultCustomPropertyValuesFromAttrs } from '@/domain/attrs/customPropertyValues'

const { currentUser, isAdmin } = useAuth()
const {
  draftStatus,
  editRevision,
  model,
  state,
  isLoading,
  loadProgress,
  initialSnapshotReady,
  catalogReady,
  errorMessage,
  catalogLoadWarning,
  retryCatalogLoad,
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
  createDiagramBaseline,
  ensureNotationRelationsAndRules,
  isNotationRelationsAndRulesLoading,
  whenCatalogReady,
  whenBackgroundReady,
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
} = useModelEditor(() => currentUser.value?.id ?? null)

const loadedChildrenFor = computed(() => partialStore.store.loadedChildrenFor)
const childrenPages = computed(() => partialStore.store.childrenPages)
const detachedModelId = computed(() => state.value.modelId || null)
const detachedSnapshotOptions = { defaultsCatalog: () => state.value }
const oefDetachedSnapshot = useDetachedModelSnapshot(detachedModelId, detachedSnapshotOptions)
const isPreparingValidation = ref(false)
const saveAuditOpen = ref(false)
const saveAuditIssues = ref<SaveAuditIssue[]>([])
const saveAuditBlocked = ref(false)
const saveAuditNodeNames = ref<Record<string, string>>({})
/** Let Vue paint the saving toast before sync/CPU-heavy pre-save work. */
const yieldToUiPaint = (): Promise<void> =>
  new Promise(resolve => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })
const detachedOverlayReady = computed(
  () =>
    oefDetachedSnapshot.loadedModelId.value === state.value.modelId &&
    !oefDetachedSnapshot.stale.value &&
    oefDetachedSnapshot.snapshot.value !== null
)
const detachedOverlay = computed(() => {
  const remote = oefDetachedSnapshot.snapshot.value
  if (!detachedOverlayReady.value || !remote) {
    return { nodes: [] as typeof state.value.nodes, links: [] as typeof state.value.links }
  }
  return applyLocalModelDelta(remote, state.value)
})
const detachedConsumerLinks = computed(() => detachedOverlay.value.links)
const remoteCascadeConflictCount = computed(
  () =>
    state.value.links.filter(link =>
      partialStore.store.remoteCascadeConflictLinkIds.has(link.id)
    ).length
)
const granularSyncFailures = ref(
  new Map<string, { entity: string; message: string; retry: () => void }>()
)
const firstGranularSyncFailure = computed(
  () => granularSyncFailures.value.values().next().value ?? null
)

function discardRemoteCascadeConflictLinks(): void {
  partialStore.discardRemoteCascadeConflictLinks()
  saveError.value = null
}

async function reloadAfterRemoteCascadeConflict(): Promise<void> {
  saveError.value = null
  const result = await scopedReload.reloadPartialEditor()
  if (!result.ok && result.error) setUiError(result.error)
}

const modelLiveSyncEnabled = computed(
  () => !!model.value && !isLoading.value && !errorMessage.value
)

const { hasGrant } = useFeatureGrants()
const { checkPermission } = usePermissions()
const { t, locale } = useI18n()

const { list: wikiDocumentsList, fetchList: fetchWikiDocuments } = useWikiDocuments()
/** Правка содержимого модели (диаграмма, узлы, документы), не только просмотр по шаре VIEW */
const canInspectDiagramJson = computed(() => canEditByAccessPermission(model.value))

/** Документация на уровне модели (attrs.documentFileId), для кнопки wiki в шапке при доступе VIEW */
const modelRootDocumentFileId = computed((): string | null => {
  const raw = model.value?.attrs
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as { documentFileId?: unknown }
    return typeof p.documentFileId === 'string' && p.documentFileId.trim().length > 0
      ? p.documentFileId.trim()
      : null
  } catch {
    return null
  }
})

const canAccessWiki = computed(() => hasGrant('model.wiki.create'))

const canCreateWiki = computed(
  () => canInspectDiagramJson.value && canAccessWiki.value
)

/** Wiki UI: grant required; create needs EDIT, open existing ok on VIEW */
const showModelWikiHeaderButton = computed(
  () =>
    canAccessWiki.value &&
    (!!modelRootDocumentFileId.value || canInspectDiagramJson.value)
)

const {
  selectedNodeId,
  selectedDiagramId,
  selectedModelNodeIds,
  selectedInstanceIds,
  selectedModelLinkId,
  selectedEdgeInstanceId,
  selectedCanvasElementId,
  selectedNode,
  selectedLink,
  selectedNodeInstanceId,
  selectedLinkEdgeInstanceId,
  selectedNodeLoading,
  selectedNodeError,
  retrySelectedNode,
  applyDiagramSelection,
} = useModelSelection({
  state,
  mergeNodes: (nodes, guard) => partialStore.mergePartialEntities(nodes, [], guard),
  beginRequest: () => partialStore.store.beginRequest('selection-node'),
  isRequestCurrent: guard => partialStore.store.isRequestCurrent(guard),
})
bindOpenSelectionRemap(
  () => ({
    diagramId: selectedDiagramId.value,
    nodeId: selectedNodeId.value,
    modelNodeIds: selectedModelNodeIds.value,
  }),
  (next: { diagramId: string | null; nodeId: string | null; modelNodeIds: string[] }) => {
    selectedDiagramId.value = next.diagramId
    selectedNodeId.value = next.nodeId
    selectedModelNodeIds.value = next.modelNodeIds
  }
)
const diagramScope = useDiagramScope({
  state,
  selectedDiagramId,
  partialStore,
  autoOpen: true,
  beforeOpen: whenCatalogReady,
})
const diagramScopeError = diagramScope.error
const diagramScopeReady = diagramScope.diagramScopeReady
const scopedReload = useModelScopedReload({
  state,
  model,
  modelDirty,
  modelInitialName,
  selectedDiagramId,
  partialStore,
  reopenDiagramScope: async diagramId => {
    if (selectedDiagramId.value !== diagramId) return
    await diagramScope.reload()
    if (diagramScope.error.value) {
      throw new Error(diagramScope.error.value.message)
    }
  },
  refreshTreeScopes: async scopes => {
    await Promise.all(scopes.map(scope => partialStore.refreshChildrenScope(scope)))
  },
  captureUnsavedDraft: () => {
    if (!model.value || !hasUnsavedChanges.value) return null
    const snapshot = createModelEditorDraftSnapshot(state.value, model.value, modelDirty.value)
    persistModelDraft()
    return snapshot
  },
  presentUnsavedDraft: snapshot => {
    offerModelDraft(snapshot)
  },
  t: key => t(key),
})
assignScopedReload({
  reload: async () => {
    const result = await scopedReload.reloadPartialEditor()
    if (!result.ok && result.error) setUiError(result.error)
    return result.ok
  },
  invalidate: scopedReload.invalidate,
})
const showShareModal = ref(false)
const showCompareModal = ref(false)

const versionDiff = useModelVersionDiff()

// Document modal — initialized later after all dependencies are defined (see useDocumentModal call below)

async function handleOpenCompareModal() {
  const modelId = state.value.modelId
  if (!modelId || !hasGrant('model.compareVersions')) return
  showCompareModal.value = true
  versionDiff.clearCompare()
  await Promise.all([
    versionDiff.fetchRelatedVersions(modelId),
    versionDiff.loadBaseFromApi(modelId),
  ])
}

function handleOpenRelationMatrix(): void {
  const modelId = state.value.modelId
  if (!modelId || !hasGrant('model.relationMatrix')) return
  router.push({ name: 'model-relation-matrix', params: { id: modelId } })
}

function handleOpenValidation(): void {
  const modelId = state.value.modelId
  if (!modelId) return
  router.push({ name: 'model-validation', params: { id: modelId } })
}

function handleCompareModalClose() {
  showCompareModal.value = false
  versionDiff.clearCompare()
}

const {
  batchSaveConflictRows,
  batchConflictCrossLinkWarningRows,
  handleBatchConflictReload,
  handleBatchConflictOverwrite,
} = useModelBatchConflictUi({
  state,
  batchSaveConflict,
  selectedDiagramId,
  locale,
  t: (key, params) => String(t(key, params ?? {})),
  resolveBatchSaveReload,
  resolveBatchSaveOverwrite,
})

const compareModalState = computed(() => ({
  relatedVersions: versionDiff.relatedVersions.value,
  relatedVersionsLoading: versionDiff.relatedVersionsLoading.value,
  compareTargetId: versionDiff.compareTargetId.value,
  compareTargetLoading: versionDiff.compareTargetLoading.value,
  compareTargetError: versionDiff.compareTargetError.value,
  diff: versionDiff.diff.value,
}))
const diagramRenderer = shallowRef<DiagramRenderer | null>(null)
const diagramInteractionManager = shallowRef<InteractionManager | null>(null)
const activeRightTab = ref('properties')
const { canShare: canShareModel } = useCanShare(model, {
  requiredGrant: () => hasGrant('model.shareAccess'),
})
const diagramCanvasRef = ref<InstanceType<typeof ModelDiagramCanvas> | null>(null)
const workspaceLayoutRef = ref<{ setRightCollapsed: (value: boolean) => void } | null>(null)
const canvasAreaRef = ref<HTMLElement | null>(null)
const treePanelRef = ref<InstanceType<typeof ModelTreePalettePanel> | null>(null)
const focusedDraftToken = ref<string | null>(null)
const showDraftPrompt = computed(
  () => !draftPromptDismissed.value && pendingDraftChanges.value.length > 0
)

function focusDraftChange(change: ModelDraftChange): void {
  activeRightTab.value = 'properties'
  if (change.kind === 'diagram') {
    applyDiagramSelection(change.id)
    void nextTick(() => treePanelRef.value?.focusDiagram?.(change.id))
    return
  }
  if (change.kind === 'node') {
    selectedModelLinkId.value = null
    selectedNodeId.value = change.id
    selectedModelNodeIds.value = [change.id]
    void nextTick(() => treePanelRef.value?.focusNode?.(change.id))
    return
  }
  if (change.kind === 'link') {
    const diagram = state.value.diagrams.find(
      item =>
        !item._isDeleted &&
        item.parsedAttrs.instances.edges.some(edge => edge.modelLinkId === change.id)
    )
    if (diagram) applyDiagramSelection(diagram.id)
    selectedNodeId.value = null
    selectedModelNodeIds.value = []
    selectedModelLinkId.value = change.id
  }
}

function focusSingleDraftChange(): void {
  if (draftPromptDismissed.value || isLoading.value) return
  const changes = pendingDraftChanges.value
  if (changes.length !== 1) return
  const change = changes[0]
  if (!change || !pendingModelDraft.value) return
  const token = [
    pendingModelDraft.value.model.id,
    pendingModelDraft.value.savedAt,
    modelDraftChangeKey(change),
  ].join(':')
  if (focusedDraftToken.value === token) return
  focusedDraftToken.value = token
  void nextTick(() => focusDraftChange(change))
}

watch(pendingDraftChanges, () => {
  focusSingleDraftChange()
})
const showDiagramCopyWizard = ref(false)
const sourceDiagramIdForCopy = ref('')
const diagramCopySuccess = ref(false)
let diagramCopySuccessTimer: ReturnType<typeof setTimeout> | null = null
const UNTYPED_TYPE_NAMES = new Set(['diagram only'])

const normalizeTypeName = (value: string | undefined): string => value?.trim().toLowerCase() ?? ''
const isUntypedTypeName = (value: string | undefined): boolean =>
  UNTYPED_TYPE_NAMES.has(normalizeTypeName(value))
const isUntypedNodeTypeId = (nodeTypeId: string): boolean =>
  isUntypedTypeName(state.value.nodeTypes.find(type => type.id === nodeTypeId)?.name)
const isUntypedLinkTypeId = (linkTypeId: string): boolean =>
  isUntypedTypeName(state.value.linkTypes.find(type => type.id === linkTypeId)?.name)

const canUndo = computed(() => diagramCanvasRef.value?.getCanUndo() ?? false)
const canRedo = computed(() => diagramCanvasRef.value?.getCanRedo() ?? false)
const activeDiagram = computed(() =>
  selectedDiagramId.value
    ? (state.value.diagrams.find(
        diagram => diagram.id === selectedDiagramId.value && !diagram._isDeleted
      ) ?? null)
    : null
)

/** Wiki-страница активной диаграммы (parsedAttrs.documentFileId) — пункт тулбара канвы */
const activeDiagramDocumentFileId = computed((): string | null => {
  const d = activeDiagram.value
  const raw = d?.parsedAttrs?.documentFileId
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null
})

const showDiagramWikiToolbarButton = computed(
  () =>
    canAccessWiki.value &&
    (!!activeDiagramDocumentFileId.value || canInspectDiagramJson.value)
)

const {
  gridVisible,
  miniMapVisible,
  snapEnabled,
  alignEnabled,
  rulersEnabled,
  lockAnchorsEnabled,
  attachToOutlineEnabled,
  edgeEditPointsEnabled,
  floatingStyleEnabled,
  commentsVisible,
  selectionSyncEnabled,
  paletteVisible,
  autoLinkInGroups,
  diagramNavigationOnlyMode,
  defaultEdgeType,
  canvasToggleButtons,
  defaultLinkTypeOptions,
} = useModelToolbarState(
  computed(() => currentUser.value?.id ?? null),
  computed(() => !!activeDiagram.value),
  computed(() => hasGrant('model.comments')),
)

const commentsSurfaceVisible = computed(
  () => hasGrant('model.comments') && commentsVisible.value
)

/** Версии текущей диаграммы (тот же model + name), от новых к старым по семверу */
const diagramVersionsForCurrentName = computed(() => {
  const diagram = activeDiagram.value
  if (!diagram) return []
  const sameName = state.value.diagrams.filter(
    d => !d._isDeleted && d.modelId === diagram.modelId && d.name.trim() === diagram.name.trim()
  )
  return [...sameName].sort((a, b) => compareVersions(b.version, a.version))
})

/** Последняя (редактируемая) версия диаграммы по имени */
const latestDiagramVersion = computed(() => diagramVersionsForCurrentName.value[0] ?? null)

/** Открыта старая версия — только просмотр, без редактирования */
const isDiagramReadOnlyBaseline = computed(
  () =>
    !!activeDiagram.value &&
    !!latestDiagramVersion.value &&
    activeDiagram.value.id !== latestDiagramVersion.value.id
)

/** Диаграмма с таким id уже сохранена на сервере (не temp id до первого save) */
const isSelectedDiagramPersistedOnServer = computed(() => {
  const id = selectedDiagramId.value
  if (!id) return false
  const d = state.value.diagrams.find(diagram => diagram.id === id && !diagram._isDeleted)
  return !!d && !d._isNew
})

// --- Комментарии к диаграмме / элементам холста ---
const commentsPanelRef = ref<InstanceType<typeof CommentsPanel> | null>(null)

type CommentSelection = {
  instanceId: string
  targetType: 'node' | 'edge'
  label: string
}

const commentSelection = computed<CommentSelection | null>(() => {
  const el = selectedCanvasElementId.value
  const diagram = activeDiagram.value
  if (!el || !diagram || el.startsWith('instance-') === false && !el.startsWith('edge-')) return null

  if (el.startsWith('instance-')) {
    const instanceId = el.slice('instance-'.length)
    const inst = diagram.parsedAttrs.instances.nodes.find(item => item.id === instanceId)
    if (!inst) return null
    const node = state.value.nodes.find(n => n.id === inst.modelNodeId && !n._isDeleted)
    return { instanceId, targetType: 'node', label: node?.name ?? t('comments.elementUnknown') }
  }
  const edgeId = el.slice('edge-'.length)
  const edge = diagram.parsedAttrs.instances.edges.find(item => item.id === edgeId)
  if (!edge) return null
  const linkType = edge.modelLinkId
    ? state.value.links.find(l => l.id === edge.modelLinkId && !l._isDeleted)?.linkTypeId
    : null
  const linkTypeName = linkType
    ? state.value.linkTypes.find(lt => lt.id === linkType)?.name
    : null
  return {
    instanceId: edgeId,
    targetType: 'edge',
    label: linkTypeName ?? t('comments.elementUnknown'),
  }
})

/** Фокус на элементе: выделить на канвасе и центрировать/приблизить */
function focusCommentInstance(instanceId: string, targetType: 'node' | 'edge'): void {
  selectedCanvasElementId.value = (targetType === 'edge' ? 'edge-' : 'instance-') + instanceId
  if (targetType === 'edge') {
    selectedEdgeInstanceId.value = instanceId
    selectedInstanceIds.value = []
  } else {
    selectedInstanceIds.value = [instanceId]
    selectedEdgeInstanceId.value = null
  }
  void nextTick(() => {
    diagramCanvasRef.value?.focusInstance(instanceId, targetType)
  })
}

/**
 * Экземпляр для бейджей комментариев на канвасе: тот же module-level стор,
 * что и у панели (read-state не трогаем — isActive=false).
 */
const commentCountsForBadges = useComments({
  diagramId: computed(() => activeDiagram.value?.id ?? null),
  currentUserId: computed(() => currentUser.value?.id ?? null),
  isActive: computed(() => false),
})

const commentBadgeCounts = computed<Record<string, number>>(
  () => commentCountsForBadges.counts.value?.byInstance ?? {},
)

const commentBadgeUnresolvedCounts = computed<Record<string, number>>(
  () => commentCountsForBadges.counts.value?.byInstanceUnresolved ?? {},
)

function refreshCommentBadgeCounts(): void {
  void commentCountsForBadges.refreshCountsOnly()
}

watch(
  () => activeDiagram.value?.id ?? null,
  id => {
    if (id) void commentCountsForBadges.load()
  },
  { immediate: true },
)

/** Глубокая ссылка с главной: ?tab=comments&commentId=…&instanceId=…&targetType=… */
const pendingCommentFocus = (() => {
  const q = new URLSearchParams(window.location.search)
  if (q.get('tab') !== 'comments') return null
  const commentId = q.get('commentId')
  if (!commentId) return null
  const instanceId = q.get('instanceId')
  const targetType = q.get('targetType') === 'edge' ? 'edge' : 'node'
  return { commentId, instanceId, targetType: targetType as 'node' | 'edge' }
})()
const commentFocusThreadId = ref<string | null>(pendingCommentFocus?.commentId ?? null)
let commentFocusApplied = !pendingCommentFocus

watch(
  () => activeDiagram.value?.id ?? null,
  diagramId => {
    if (!diagramId || commentFocusApplied || !pendingCommentFocus) return
    if (!hasGrant('model.comments')) {
      commentFocusApplied = true
      return
    }
    commentFocusApplied = true
    if (!pendingCommentFocus.instanceId) return
    const focus = () => focusCommentInstance(pendingCommentFocus.instanceId!, pendingCommentFocus.targetType)
    void nextTick(() => {
      focus()
      // канвас мог ещё не отрендериться — повторяем через паузу
      window.setTimeout(focus, 800)
    })
  },
  { immediate: true },
)

/** Клик по бейджу: выделить элемент, показать его тред в панели комментариев */
function onCommentBadgeClick(payload: { targetType: 'node' | 'edge'; instanceId: string }): void {
  if (!hasGrant('model.comments')) return
  focusCommentInstance(payload.instanceId, payload.targetType)
  activeRightTab.value = 'comments'
}

/** Несохранённые правки именно открытой диаграммы (canvas + участвующие узлы/связи). */
const hasUnsavedDiagramChanges = computed(() => {
  void editRevision?.value
  const diagram = activeDiagram.value
  if (!diagram) return false
  if (diagram._isDirty || diagram._isNew) return true
  const nodeIds = new Set(diagram.parsedAttrs.instances.nodes.map(item => item.modelNodeId))
  const linkIds = new Set(diagram.parsedAttrs.instances.edges.map(item => item.modelLinkId))
  return (
    state.value.nodes.some(
      node => (node._isDirty || node._isNew || node._isDeleted) && nodeIds.has(node.id)
    ) ||
    state.value.links.some(
      link => (link._isDirty || link._isNew || link._isDeleted) && linkIds.has(link.id)
    )
  )
})

const {
  diagramLocksForTree,
  diagramLockBlockedByOther,
  diagramLockHolderName,
  diagramLockServerNewerWhileBlocked,
  isDiagramLockHolder,
  isDiagramReadOnly,
  remoteEditorPointer,
  diagramSpectators,
  liveScene,
  liveStatus,
  liveCanvasEpoch,
  onLiveCollaborationGesture,
  scheduleDebouncedLivePush,
  onCanvasMouseMoveForPointer,
  onCanvasMouseLeaveForPointer,
  handleReloadModelForDiagramLock: reloadModelForDiagramLock,
  verifyLockBeforeSave,
  lockLost,
  retryAcquire,
} = useModelEditorSync({
  modelId: computed(() => state.value.modelId || null),
  state,
  model,
  enabled: modelLiveSyncEnabled,
  isLoading,
  initialSnapshotReady,
  catalogReady,
  isSaving,
  modelDirty,
  selectedDiagramId,
  activeDiagramUpdatedAt: computed(() => activeDiagram.value?.updatedAt ?? null),
  isActiveDiagramLatest: computed(
    () =>
      !!activeDiagram.value &&
      !!latestDiagramVersion.value &&
      activeDiagram.value.id === latestDiagramVersion.value.id
  ),
  isDiagramReadOnlyBaseline,
  canEditModel: canInspectDiagramJson,
  canInspectDiagramJson,
  isSelectedDiagramPersistedOnServer,
  hasUnsavedDiagramChanges,
  diagramScopeReady,
  currentUserId: computed(() => currentUser.value?.id ?? null),
  getDiagramRenderer: () => diagramRenderer.value,
  onDiagramCommentEvent: msg => {
    // Бейджи обновляем всегда; открытая панель дополнительно перезагрузит треды
    void commentCountsForBadges.refreshCountsOnly()
    commentsPanelRef.value?.handleBroadcast(msg)
  },
  ensureNotationRelationsAndRules,
  granularSync: {
    store: partialStore.store,
    publishMaterializedRows: partialStore.publishMaterializedRows,
    refreshVisibleChildrenScope: partialStore.refreshVisibleChildrenScope,
    invalidateChildrenScope: partialStore.invalidateChildrenScope,
    onDetachedSnapshotInvalidated: () => {
      oefDetachedSnapshot.invalidateAfterRemoteSync()
    },
    onDiagramReferencesInvalidated: invalidateTraceabilityDiagrams,
    onSyncError: (event, message, retry) => {
      const next = new Map(granularSyncFailures.value)
      next.set(`${event.entity}:${event.id}`, { entity: event.entity, message, retry })
      granularSyncFailures.value = next
    },
    onSyncRecovered: event => {
      const next = new Map(granularSyncFailures.value)
      next.delete(`${event.entity}:${event.id}`)
      granularSyncFailures.value = next
    },
  },
  boundedSync: {
    materializedScopes: partialStore.materializedChildrenScopes,
    refreshVisibleChildrenScope: partialStore.refreshVisibleChildrenScope,
    prepareVisibleChildrenScopeRefresh: partialStore.prepareVisibleChildrenScopeRefresh,
    reloadOpenDiagramScope: async (diagramId, signal) => {
      if (selectedDiagramId.value !== diagramId) return
      await diagramScope.reload(signal)
      if (signal.aborted) return
      if (diagramScope.error.value) {
        throw new Error(diagramScope.error.value.message)
      }
    },
    onDetachedSnapshotInvalidated: () => {
      oefDetachedSnapshot.invalidateAfterRemoteSync()
      invalidateTraceabilityDiagrams()
    },
    onSyncError: (_reason, message, retry) => {
      const next = new Map(granularSyncFailures.value)
      next.set('bounded:model', { entity: 'model', message, retry })
      granularSyncFailures.value = next
    },
    onSyncRecovered: () => {
      const next = new Map(granularSyncFailures.value)
      next.delete('bounded:model')
      granularSyncFailures.value = next
    },
  },
  onModelUnavailable: status => {
    errorMessage.value =
      status === 403 ? t('models.modelAccessRevoked') : t('models.modelNoLongerAvailable')
  },
})

async function handleReloadModelForDiagramLock() {
  await reloadModelForDiagramLock(async () => {
    const result = await scopedReload.reloadPartialEditor({ mode: 'lock' })
    if (!result.ok && result.error) setUiError(result.error)
  })
}

const displayDiagram = computed(() => {
  const row = activeDiagram.value
  const scene = liveScene?.value
  if (!row || !scene || !diagramLockBlockedByOther.value) return row
  const instances = { nodes: scene.nodes, edges: scene.edges }
  return { ...row, parsedAttrs: { ...row.parsedAttrs, instances } }
})
const liveLabel = computed(() =>
  liveStatus?.value
    ? t(`models.draftSync.${liveStatus.value}`, { name: diagramLockHolderName.value })
    : ''
)
watch(
  [diagramLockBlockedByOther, selectedDiagramId],
  ([blocked, id], [wasBlocked, previousId]) => {
    if (wasBlocked && !blocked && !hasUnsavedDiagramChanges.value && id && id === previousId) {
      void diagramScope.reload(undefined, true)
    }
  }
)
watch(
  [() => activeDiagram.value?.parsedAttrs.instances, editRevision, hasUnsavedDiagramChanges],
  () => {
    scheduleDebouncedLivePush()
  },
  { deep: true }
)

const baselineCreating = ref(false)
const baselineError = ref<string | null>(null)
async function handleCreateBaseline() {
  const diagram = activeDiagram.value
  if (!diagram || isDiagramReadOnly.value || !hasGrant('model.createBaseline')) return
  baselineError.value = null
  baselineCreating.value = true
  try {
    const created = await createDiagramBaseline(diagram.id)
    if (created) {
      if (diagramRenderer.value) {
        await nextTick()
        await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
        const exporter = new SvgExporter(diagramRenderer.value)
        let svg = exporter.exportSVG({
          includeBackground: true,
          backgroundColor:
            getComputedStyle(document.documentElement).getPropertyValue('--base-bg').trim() ||
            '#ffffff',
          padding: 24,
        })
        svg = appendDiagramCaption(svg, {
          diagramName: created.name,
          diagramVersion: created.version,
          notationName: activeDiagramNotationName.value,
          notationVersion: activeDiagramNotationVersion.value,
        })
        void uploadDiagramSvg(created.id, svg)
      }
      selectedDiagramId.value = created.id
    } else {
      baselineError.value = t('models.baselineCreateError')
    }
  } finally {
    baselineCreating.value = false
  }
}

const diagramScopeLoadingText = computed(() => {
  const current = diagramScope.progress.value
  if (!current || current.total === 0) return t('models.diagramLoading')
  return `${t('models.diagramLoading')} ${current.loaded}/${current.total}`
})
watch(selectedDiagramId, () => {
  baselineError.value = null
})

async function retryDiagramScope(): Promise<void> {
  await whenCatalogReady()
  await diagramScope.reload()
}

const activeNotationId = computed(() => activeDiagram.value?.notationId ?? null)
const isActiveNotationRulesLoading = computed(() =>
  isNotationRelationsAndRulesLoading(activeNotationId.value)
)
const availableNodeComponents = computed(() => {
  const notationId = activeNotationId.value
  const node = selectedNode.value
  if (!notationId || !node) return []
  return resolveComponentByNodeType(state.value.components, notationId, node.nodeTypeId)
})

const layoutBusy = ref(false)
const showLayoutPreviewModal = ref(false)
const layoutPreviewBefore = ref<DiagramAttrs | null>(null)
const uiError = ref<string | null>(null)
let uiErrorTimer: ReturnType<typeof setTimeout> | null = null
const setUiError = (msg: string) => {
  if (uiErrorTimer) clearTimeout(uiErrorTimer)
  uiError.value = msg
  uiErrorTimer = setTimeout(() => {
    uiError.value = null
    uiErrorTimer = null
  }, 5000)
}

function handleLayoutPreviewApply(after: DiagramAttrs) {
  showLayoutPreviewModal.value = false
  layoutPreviewBefore.value = null
  diagramCanvasRef.value?.applyLayoutResult(after)
}

function handleLayoutPreviewClose() {
  showLayoutPreviewModal.value = false
  layoutPreviewBefore.value = null
}

const {
  newerNotationVersions,
  activeDiagramNotationName,
  activeDiagramNotationVersion,
  activeDiagramNotationOwnerLabel,
  canOpenActiveDiagramNotation,
} = useNotationVersionBanner({
  state,
  activeDiagram,
  activeNotationId,
  selectedDiagramId,
  t: (key, params) => String(t(key, params ?? {})),
  ensureNotationRelationsAndRules,
  setUiError,
})

/** Условия показа чипа миграции в шапке — те же, что были у баннера на канве. */
const headerNewerNotationVersion = computed(() => {
  if (
    newerNotationVersions.value.length === 0 ||
    !activeDiagram.value ||
    !diagramScopeReady.value ||
    isDiagramReadOnly.value
  ) {
    return ''
  }
  return newerNotationVersions.value[0]?.version ?? ''
})

const {
  showMigrateModal,
  migrateTarget,
  isMigrating,
  migratePreviewUnmapped,
  openMigrateModal,
  closeMigrateModal,
  confirmMigrateNotation,
} = useDiagramNotationMigration({
  state,
  activeDiagram,
  isDiagramReadOnly,
  newerNotationVersions,
  t: (key, params) => String(t(key, params ?? {})),
  setUiError,
  markDiagramDirty,
  markNodeDirty,
  markLinkDirty,
  ensureNotationRelationsAndRules,
  ensureNotationImportCatalog: (notationId, catalogOptions) =>
    ensureNotationImportCatalog({
      modelId: state.value.modelId,
      notationId,
      state,
      ensureNotationRelationsAndRules,
      force: catalogOptions?.force,
    }),
})

const {
  showNoteEditorModal,
  editingNoteInstanceId,
  noteEditorText,
  isNoteInstance,
  openNoteEditor,
  saveNoteEditor,
  cancelNoteEditor,
} = useNoteEditor(activeDiagram, isDiagramReadOnly, markDiagramDirty)

const isSelectedNodeUntyped = computed(() => {
  const node = selectedNode.value
  return !!node && isUntypedNodeTypeId(node.nodeTypeId)
})
const canShowPropertiesTab = computed(() => true)
const traceabilityNodes = computed(() =>
  state.value.nodes.filter(node => !node._isDeleted && !isUntypedNodeTypeId(node.nodeTypeId))
)
const traceabilityLinkTypes = computed(() =>
  state.value.linkTypes.filter(linkType => !isUntypedLinkTypeId(linkType.id))
)
const canDragTraceabilityNodeToDiagram = (
  nodeId: string
): { allowed: boolean; reason: string } => {
  if (!activeDiagram.value) {
    return { allowed: false, reason: 'models.traceabilityDragDisabledNoActiveDiagram' }
  }
  if (isDiagramReadOnly.value) {
    return { allowed: false, reason: 'models.traceabilityDragDisabledReadOnly' }
  }

  const node = state.value.nodes.find(item => item.id === nodeId && !item._isDeleted)
  if (!node) {
    return { allowed: false, reason: 'models.traceabilityDragDisabledMissingComponent' }
  }
  const nodeType = state.value.nodeTypes.find(item => item.id === node.nodeTypeId)
  if ((nodeType?.name ?? '').trim().toLowerCase() === 'directory') {
    return { allowed: true, reason: 'models.traceabilityDragHint' }
  }

  const notationId = activeNotationId.value
  const hasComponent = hasEligibleNotationComponent({
    node,
    notationId,
    components: state.value.components,
  })
  return hasComponent
    ? { allowed: true, reason: 'models.traceabilityDragHint' }
    : { allowed: false, reason: 'models.traceabilityDragDisabledMissingComponent' }
}
const beginTraceabilityRequest = (requestKey: string): ModelPartialRequestGuard =>
  partialStore.store.beginRequest(requestKey)
const isTraceabilityRequestCurrent = (guard: ModelPartialRequestGuard): boolean =>
  partialStore.store.isRequestCurrent(guard)
const mergeTraceabilityEntities = (
  nodes: readonly NodeResponse[],
  links: readonly LinkResponse[],
  guard: ModelPartialRequestGuard
): boolean => partialStore.mergePartialEntities(nodes, links, guard)
const resolveTraceabilityRows = (
  rowIds: readonly TraceabilityNeighborRef[],
  query: TraceabilityBranchQuery
): EditorGraphNeighbor[] => partialStore.store.resolveTraceabilityRows(rowIds, query)
const resolveTraceabilityDiagramReferences = (
  remoteRows: readonly DiagramReferenceResponse[],
  selectedNodeId: string
): DiagramReferenceResponse[] =>
  resolveLocalDiagramReferences(remoteRows, toRaw(state.value).diagrams, selectedNodeId)
const treeHiddenTypeIds = computed(() => hiddenNodeTypeIds(state.value.nodeTypes))
const treeHiddenNodeIds = computed(
  () =>
    new Set(
      state.value.nodes
        .filter(node => isNodeHiddenInTree(node, treeHiddenTypeIds.value))
        .map(node => node.id)
    )
)
const treeVisibleNodes = computed(() =>
  state.value.nodes.filter(
    node =>
      !node._isDeleted &&
      !isUntypedNodeTypeId(node.nodeTypeId) &&
      // Автоскрываемые типы (attrs.hideInTree / system.hideInTree, напр. Junctions):
      // видно только админам.
      (isAdmin.value || !isNodeHiddenInTree(node, treeHiddenTypeIds.value))
  )
)
/** Hidden tree root locked by the sync → root-level create buttons are hidden (MCP/admin only). */
const treeRootLocked = computed(() =>
  state.value.nodes.some(
    node =>
      node.parsedAttrs.system?.hiddenTreeRoot === true &&
      node.parsedAttrs.typeProperties?.locked === true
  )
)
const canShowTraceabilityTab = computed(() => !!selectedNode.value && !isSelectedNodeUntyped.value)
const canEditSelectedElementStyle = computed(() => {
  const diagram = activeDiagram.value
  const selectedElementId = selectedCanvasElementId.value
  if (!diagram || !selectedElementId) return false

  if (selectedElementId.startsWith('instance-')) {
    const instanceId = selectedElementId.slice('instance-'.length)
    const instance = diagram.parsedAttrs.instances.nodes.find(item => item.id === instanceId)
    return !!instance
  }

  if (selectedElementId.startsWith('edge-')) {
    const edgeId = selectedElementId.slice('edge-'.length)
    const edge = diagram.parsedAttrs.instances.edges.find(item => item.id === edgeId)
    return !!edge && edge.attrs?.isDiagramOnly !== true
  }

  return false
})
const canShowStyleTab = computed(
  () => !!activeDiagram.value && !isDiagramReadOnly.value && canEditSelectedElementStyle.value
)

function handleFloatingStyleExpand(): void {
  const next = expandStylePanel({
    rightCollapsed: true,
    composite: selectedElementIsComposite.value,
  })
  workspaceLayoutRef.value?.setRightCollapsed(next.rightCollapsed)
  activeRightTab.value = next.tab
}
const selectedElementIsComposite = computed(
  () => selectedElementDiagramStyle.value?.nodeShape === 'composite'
)
const rightPanelTabs = computed(() => {
  const tabs: { id: string; label: string; icon: string }[] = []
  if (canShowPropertiesTab.value) {
    tabs.push({ id: 'properties', label: t('models.propertiesTab'), icon: 'tune' })
  }
  if (canShowTraceabilityTab.value) {
    tabs.push({ id: 'traceability', label: t('models.traceabilityTab'), icon: 'device_hub' })
  }
  if (activeDiagram.value && hasGrant('model.comments')) {
    tabs.push({ id: 'comments', label: t('comments.tab'), icon: 'forum' })
  }
  if (canShowStyleTab.value) {
    if (selectedElementIsComposite.value) {
      tabs.push({
        id: 'composite-style',
        label: t('notations.compositeFigureStyleTab'),
        icon: 'dashboard_customize',
      })
    } else {
      tabs.push({ id: 'style', label: t('models.figureStyleTab'), icon: 'palette' })
    }
  }
  return tabs
})

// Таб из query (?tab=comments) применяется, как только он появится в списке
const queryRequestedTab = new URLSearchParams(window.location.search).get('tab')
let queryTabApplied = queryRequestedTab === null

watch([rightPanelTabs, activeRightTab], () => {
  if (
    !queryTabApplied &&
    queryRequestedTab &&
    rightPanelTabs.value.some(tab => tab.id === queryRequestedTab)
  ) {
    queryTabApplied = true
    activeRightTab.value = queryRequestedTab
    return
  }
  if (rightPanelTabs.value.some(tab => tab.id === activeRightTab.value)) return
  activeRightTab.value = rightPanelTabs.value[0]?.id ?? 'properties'
})
watch(partialStore.generation, () => {
  granularSyncFailures.value = new Map()
  oefDetachedSnapshot.invalidateAfterRemoteSync()
})

const {
  showDiagramImageShareModal,
  exportActiveDiagramAsPng,
  exportActiveDiagramAsSvg,
  uploadDiagramPreview,
} = useModelDiagramExport(
  model,
  activeDiagram,
  diagramRenderer,
  activeDiagramNotationName,
  activeDiagramNotationVersion,
  setUiError
)

const handleRenameModel = (nextName: string) => {
  if (!canInspectDiagramJson.value) return
  const error = renameModel(nextName)
  if (error) setUiError(error)
}
const handleOpenNotationEditor = (notationId: string) => {
  if (!hasGrant('notation.nav')) return
  router.push({ name: 'notation-editor', params: { id: notationId } })
}
const {
  createNodeModal,
  showCreateNodeModal,
  createNodePending,
  newNodeName,
  newNodeTypeId,
  showCreateDiagramModal,
  newDiagramName,
  newDiagramVersion,
  newDiagramNotationId,
  diagramTrashConflict,
  createDiagramPending,
  hasDiagramNameVersionConflict,
  directoryNodeType,
  nodeTypeDefaultDirectoryById,
  createNodeModalTitle,
  nonDirectoryNodeTypes,
  treeRootNodeId,
  modelSyncConfig,
  treeScopeForParent,
  resolveTreeParentId,
  ensureCompleteSiblingScope,
  canCreateNodeFromModal,
  getNextTreeOrderForParent,
  ensureDirectoryPath,
  openCreateFolder,
  openCreateRegularNode,
  createNode,
  openCreateDiagram,
  createDiagram,
  createDiagramWithBumpedVersion,
  createDiagramReplacingDeleted,
  isDirectoryNode,
  isNodeLocked,
  isSyncManagedRootParent,
  handleMoveNode,
  handleMoveDiagram,
  handleRenameNode,
  handleRenameDiagram,
} = useModelTreeOperations({
  state,
  model,
  selectedDiagramId,
  canEdit: canInspectDiagramJson,
  t: (key, params) => String(t(key, params ?? {})),
  setUiError,
  clearUiError: () => {
    uiError.value = null
  },
  markNodeDirty,
  markDiagramDirty,
  ensureDiagramAttrsLoaded: diagramId => {
    void ensureDiagramAttrsLoaded(() => state.value, diagramId)
  },
  isChildrenScopeComplete: scope =>
    partialStore.store.loadedChildrenFor.has(partialStore.store.scopeKey(scope)),
  ensureChildrenScopeComplete: partialStore.ensureChildrenScopeComplete,
  reconcileMaterializedRows: partialStore.reconcileMaterializedRows,
})

const {
  load: loadDiagramTypes,
  diagramTypeBadges,
  activeDiagramTypeBadge,
  paletteAllowedNodeTypeIds,
} = useModelEditorDiagramMeta({
  state,
  activeDiagram,
  newDiagramNotationId,
  t: (key, params) => String(t(key, params ?? {})),
  markDiagramDirty,
})

const { copied: clipboardNode, copyNode: copyNodeToClipboard, clear: clearNodeClipboard } =
  useNodeClipboard()

/** Обработчики копирования/вставки узлов дерева (только сама нода, без поддерева). */
const handleCopyNode = (nodeId: string): void => {
  const node = state.value.nodes.find(item => item.id === nodeId && !item._isDeleted)
  if (!node) return
  copyNodeToClipboard({
    nodeTypeId: node.nodeTypeId,
    name: node.name,
    attrs: clonePlainDeep(node.parsedAttrs as unknown as Record<string, unknown>),
  })
}

const handlePasteNode = async (parentNodeId: string): Promise<void> => {
  const payload = clipboardNode.value
  if (!payload) return
  if (!canInspectDiagramJson.value) return
  // Тип скопированной ноды должен существовать в этой модели: буфер переживает
  // смену модели, а applyDefaultsToEditorNode молча пропустит неизвестный тип.
  if (!isPasteableNodeType(payload, state.value.nodeTypes)) {
    clearNodeClipboard()
    setUiError(t('models.pasteNodeUnknownType'))
    return
  }
  // Гранты/запреты sync-моделей повторяют openCreateRegularNode.
  if (parentNodeId == null && !hasGrant('model.tree.createRootNode')) return
  if (parentNodeId != null && !hasGrant('model.tree.createNode')) return
  if (isSyncManagedRootParent(parentNodeId)) {
    setUiError(t('models.syncRootForbidden'))
    return
  }
  if (modelSyncConfig.value.autoManaged) {
    setUiError(t('models.syncNodesForbidden'))
    return
  }
  if (isNodeLocked(parentNodeId)) {
    setUiError(t('models.folderLocked'))
    return
  }
  if (!(await ensureCompleteSiblingScope(parentNodeId))) return

  const parentNodeIdForCreate = resolveTreeParentId(parentNodeId)
  const existingSiblingNames = state.value.nodes
    .filter(
      item =>
        !item._isDeleted && (item.parentNodeId ?? null) === (parentNodeIdForCreate ?? null)
    )
    .map(item => item.name)
  const newNodeId = createId()
  const treeOrder = getNextTreeOrderForParent(parentNodeIdForCreate)
  const node = createLocalNodeFor(state, {
    id: newNodeId,
    name: uniquePasteName(payload.name, existingSiblingNames),
    nodeTypeId: payload.nodeTypeId,
    parentNodeId: parentNodeIdForCreate,
    treeOrder,
  })
  if (payload.attrs) {
    // Санитизация выполнена при копировании (dpc/oef сняты); восстанавливаем
    // вычисляемый treeOrder поверх клонированных attrs источника.
    // clonePlainDeep, а не structuredClone: буфер живёт в reactive ref,
    // payload.attrs приходит как Proxy, и structuredClone бросает DataCloneError.
    node.parsedAttrs = {
      ...(clonePlainDeep(payload.attrs) as typeof node.parsedAttrs),
      treeOrder,
    }
  }
  state.value.nodes.push(node)
  const parent = state.value.nodes.find(
    item => item.id === (parentNodeIdForCreate ?? '') && !item._isDeleted
  )
  if (parent) parent.hasChildren = true
  markNodeDirty(newNodeId)
  partialStore.reconcileMaterializedRows([
    treeScopeForParent(parentNodeIdForCreate),
  ])
  void nextTick().then(() => {
    treePanelRef.value?.focusNode?.(newNodeId)
  })
}
const lazyTreeSearchQuery = ref('')
const lazyTreeSearch = useLazyTreeSearch({
  modelId: computed(() => state.value.modelId),
  treeRootNodeId,
  query: lazyTreeSearchQuery,
  mergeNodes: (nodes, guard) => partialStore.mergePartialEntities(nodes, [], guard),
  beginRequest: () => partialStore.store.beginRequest('tree-search-selection'),
  isRequestCurrent: guard => partialStore.store.isRequestCurrent(guard),
})

const applyLazyTreeSelection = async (
  selection: LazyTreeSearchSelection,
  hit: ModelSearchHit
): Promise<void> => {
  if (selection.nodePath.length === 0 && !selection.diagramId) return

  if (selection.nodePath.length > 0) {
    treePanelRef.value?.expandPath?.(
      hit.kind === 'node' ? selection.nodePath.slice(0, -1) : selection.nodePath
    )
    if (hit.kind === 'node') {
      handleTreeSelectNode(hit.id)
    }
  }

  lazyTreeSearchQuery.value = ''
  await nextTick()

  if (hit.kind === 'node') {
    await treePanelRef.value?.focusNode?.(hit.id)
    return
  }
  if (selection.diagramId) {
    await treePanelRef.value?.focusDiagram?.(selection.diagramId, () => true)
  }
}

let lastTreeSearchHit: ModelSearchHit | null = null

/**
 * Синхронизация «элемент на канве / Найти в дереве» → дерево.
 * Узел может быть ещё не загружен (ленивое дерево), поэтому сначала
 * материализуем ветку через /ancestors, затем подгружаем детей каждой
 * папки пути (иначе раскрываются только уже загруженные уровни), раскрываем
 * путь сверху вниз и фокусируемся на самом элементе.
 */
const focusModelNodeInTree = async (
  modelNodeId: string,
  isCurrent: () => boolean = () => true
): Promise<void> => {
  if (!modelNodeId) return
  const path = await lazyTreeSearch.materializeNodePathById(modelNodeId, isCurrent)
  if (!isCurrent()) return
  if (path.nodePath.length === 0) return
  const ancestors = path.nodePath.slice(0, -1)
  for (const ancestorId of ancestors) {
    await partialStore.loadChildren({ kind: 'node', nodeId: ancestorId })
    if (!isCurrent()) return
  }
  treePanelRef.value?.expandPath?.(ancestors)
  await nextTick()
  if (!isCurrent()) return
  await treePanelRef.value?.focusNode?.(modelNodeId, isCurrent)
}

const handleTreeSearchHit = async (hit: ModelSearchHit): Promise<void> => {
  lastTreeSearchHit = hit
  const selection = await lazyTreeSearch.selectHit(hit)
  if (lazyTreeSearch.selectionError.value) return
  await applyLazyTreeSelection(selection, hit)
}

const retryTreeSearchSelection = async (): Promise<void> => {
  const selection = await lazyTreeSearch.retrySelection()
  if (!lastTreeSearchHit || lazyTreeSearch.selectionError.value) return
  await applyLazyTreeSelection(selection, lastTreeSearchHit)
}
const closeCreateNodeModal = (): void => {
  if (!createNodePending.value) showCreateNodeModal.value = false
}

const {
  showImportWizard,
  isImportingOef,
  oefImportProgress,
  oefImportReport,
  oefWarningLabel,
  handleOefImportSubmit,
} = useOefImport({
  state,
  treeRootNodeId,
  t: (key, params) => String(t(key, params ?? {})),
  setUiError,
  loadModel: async () => {
    const result = await scopedReload.reloadPartialEditor()
    if (!result.ok && result.error) setUiError(result.error)
  },
  getExistingNodes: () => detachedOverlay.value.nodes,
  getExistingLinks: () => detachedOverlay.value.links,
  isExistingLinksReady: () => detachedOverlayReady.value,
})

async function ensureImportNotationCatalog(notationId: string): Promise<void> {
  await ensureNotationImportCatalog({
    modelId: state.value.modelId,
    notationId,
    state,
    ensureNotationRelationsAndRules,
  })
}

async function ensureImportDiagramAttrs(): Promise<void> {
  await ensureAllDiagramAttrsLoaded(() => state.value)
}

const getLinkTypeName = (linkTypeId: string): string =>
  state.value.linkTypes.find(item => item.id === linkTypeId)?.name ?? t('models.unknownLinkType')

const resolveRelationForLink = (link: EditorLink): RelationResponse | null => {
  const notationId = activeNotationId.value
  if (!notationId) return null

  const explicitRelationId = link.parsedAttrs.notationRelations[notationId]?.relationId
  if (explicitRelationId) {
    const explicitRelation = state.value.relations.find(
      item => item.id === explicitRelationId && item.notationId === notationId
    )
    if (explicitRelation) return explicitRelation
  }

  return (
    state.value.relations.find(
      item => item.notationId === notationId && item.linkTypeId === link.linkTypeId
    ) ?? null
  )
}

const formatCustomPropertyValue = (value: unknown): string => {
  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value.length > 0 ? value : '""'
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  try {
    const serialized = JSON.stringify(value)
    return serialized ?? String(value)
  } catch {
    return String(value)
  }
}

const getReuseLinkCustomProperties = (link: EditorLink): Array<{ name: string; value: string }> => {
  const notationId = activeNotationId.value
  if (!notationId) return []

  const relation = resolveRelationForLink(link)
  if (!relation) return []

  const scopedValues = getDiagramScopedLinkValues({
    diagram: activeDiagram.value?.parsedAttrs,
    modelLinkId: link.id,
    notationId,
    relationId: relation.id,
    linkAttrsFallback: link.parsedAttrs,
  })
  const relationProperties = parseEntityAttrs(relation.attrs ?? null).customProperties

  const result: Array<{ name: string; value: string }> = []
  for (const property of relationProperties) {
    if (!Object.prototype.hasOwnProperty.call(scopedValues, property.name)) continue
    result.push({
      name: property.name,
      value: formatCustomPropertyValue(scopedValues[property.name]),
    })
  }

  for (const [name, value] of Object.entries(scopedValues)) {
    if (result.some(item => item.name === name)) continue
    result.push({ name, value: formatCustomPropertyValue(value) })
  }

  return result
}

const deepClone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const isDiagramNoteModelNodeId = (modelNodeId: string): boolean =>
  isDiagramNoteModelNodeIdHelper(modelNodeId)

const isUntypedModelLinkId = (modelLinkId: string): boolean => {
  const link = state.value.links.find(item => item.id === modelLinkId && !item._isDeleted)
  if (!link) return false
  return isUntypedLinkTypeId(link.linkTypeId)
}

const isDirectoryNoteInstanceId = (instanceId: string): boolean => {
  const diagram = activeDiagram.value
  if (!diagram) return false
  const instance = diagram.parsedAttrs.instances.nodes.find(item => item.id === instanceId)
  return instance?.attrs?.isDirectoryNote === true
}

const pushDiagramHistory = (command: { execute: () => void; undo: () => void }) => {
  const history = diagramInteractionManager.value?.history
  if (history && typeof history.execute === 'function') {
    history.execute(command)
    return
  }
  command.execute()
}

const diagramHistoryBatcher = createDiagramHistoryBatcher({
  executeCommand: pushDiagramHistory,
})

const executeDiagramHistoryCommand = (command: { execute: () => void; undo: () => void }) => {
  diagramHistoryBatcher.flush()
  pushDiagramHistory(command)
}

const recordDiagramHistory = (key: string, command: { execute: () => void; undo: () => void }) => {
  if (isDiagramReadOnly.value || !activeDiagram.value) return
  diagramHistoryBatcher.record(key, command)
}

const commitDiagramHistory = (command: { execute: () => void; undo: () => void }) => {
  if (isDiagramReadOnly.value || !activeDiagram.value) return
  diagramHistoryBatcher.commit(command)
}

const {
  applyNodeInstanceStyleSnapshot,
  applyEdgeInstanceStyleSnapshot,
  handleDiagramElementStyleChange,
  selectedElementDiagramStyle,
  hasDiagramStyleOverride,
  restoreStyleFromNotation,
} = useModelEditorElementStyle({
  state,
  activeDiagram,
  activeNotationId,
  selectedCanvasElementId,
  selectedModelNodeIds,
  selectedModelLinkId,
  recordDiagramHistory,
  commitDiagramHistory,
  markDiagramDirty,
  isNoteInstance,
  setUiError,
  t: (key, params) => String(t(key, params ?? {})),
})

const {
  nodeBindingComponentId,
  nodeCustomProperties,
  nodeTypeCustomProperties,
  nodeTypeScopedValues,
  linkTypeCustomProperties,
  linkTypeScopedValues,
  nodeScopedValues,
  diagramsForProps,
  linkBindingRelationId,
  linkScopedValues,
  setNodeTypePropertyValue,
  setLinkTypePropertyValue,
  setNodeScopedValue,
  setLinkScopedValue,
} = useModelEditorProperties({
  state,
  activeDiagram,
  activeNotationId,
  selectedNode,
  selectedLink,
  selectedNodeInstanceId,
  selectedLinkEdgeInstanceId,
  markNodeDirty,
  markLinkDirty,
  markDiagramDirty,
  recordDiagramHistory,
  applyEdgeInstanceStyleSnapshot,
})

const documentsFromApi = ref<{ fileId: string; label: string }[]>([])
let documentsFetchTimer: ReturnType<typeof setTimeout> | null = null
let documentsFetchSeq = 0

async function fetchDocumentsFromApi() {
  const modelId = state.value.modelId
  if (!modelId || isLoading.value) return
  // Avoid competing with heavy model payload downloads on the HTTP/1.1 pool.
  await whenBackgroundReady()
  if (state.value.modelId !== modelId) return

  const seq = ++documentsFetchSeq
  const params = new URLSearchParams()
  params.set('modelId', modelId)
  const notationId = activeNotationId.value
  if (notationId) params.set('notationId', notationId)
  const componentId = nodeBindingComponentId.value
  if (componentId) params.set('componentId', componentId)
  const nodeTypeId = selectedNode.value?.nodeTypeId ?? null
  if (nodeTypeId) params.set('nodeTypeId', nodeTypeId)
  const nodeId = selectedNode.value?.id ?? null
  if (nodeId) params.set('nodeId', nodeId)
  const res = await apiGet<{ fileId: string; label: string }[]>(`/documents?${params.toString()}`)
  if (seq !== documentsFetchSeq) return
  if (res.success) documentsFromApi.value = res.data
  else documentsFromApi.value = []
}

function scheduleFetchDocumentsFromApi() {
  if (documentsFetchTimer) clearTimeout(documentsFetchTimer)
  documentsFetchTimer = setTimeout(() => {
    documentsFetchTimer = null
    void fetchDocumentsFromApi()
  }, 400)
}

watch(
  () => [
    state.value.modelId,
    isLoading.value,
    activeNotationId.value,
    nodeBindingComponentId.value,
    selectedNode.value?.id,
    selectedNode.value?.nodeTypeId,
  ],
  () => {
    scheduleFetchDocumentsFromApi()
  }
)

/** Local wiki links from explicit documentFileId only — no deep UUID scan over 10k+ nodes. */
function modelDocumentsInState(): { fileId: string; label: string }[] {
  const seen = new Set<string>()
  const list: { fileId: string; label: string }[] = []
  for (const node of state.value.nodes) {
    if (node._isDeleted) continue
    const fileId = node.parsedAttrs.documentFileId
    if (typeof fileId === 'string' && fileId && !seen.has(fileId)) {
      seen.add(fileId)
      list.push({ fileId, label: `${node.name} (${t('diagram.nodeLabel')})` })
    }
  }
  for (const diagram of state.value.diagrams) {
    if (diagram._isDeleted) continue
    const fileId = diagram.parsedAttrs.documentFileId
    if (typeof fileId === 'string' && fileId && !seen.has(fileId)) {
      seen.add(fileId)
      list.push({ fileId, label: `${diagram.name} (${t('diagram.diagramLabel')})` })
    }
  }
  return list
}

const modelDocuments = computed<{ fileId: string; label: string }[]>(() => {
  const fromState = modelDocumentsInState()
  const seen = new Set<string>()
  const list: { fileId: string; label: string }[] = []
  for (const item of fromState) {
    seen.add(item.fileId)
    list.push(item)
  }
  for (const item of documentsFromApi.value) {
    if (!seen.has(item.fileId)) {
      seen.add(item.fileId)
      list.push(item)
    }
  }
  return list
})

const availableLinkRelations = computed(() => {
  const notationId = activeNotationId.value
  const link = selectedLink.value
  if (!notationId || !link) return []
  return resolveRelationByLinkType(state.value.relations, notationId, link.linkTypeId)
})

const {
  showComponentChoiceModal,
  componentChoiceOptions,
  handleComponentChoiceModalClose,
  finalizeComponentChoiceForDiagram,
  bindNodeComponent,
  bindInstanceComponent,
  addExistingNodeToDiagram,
  createNodeFromPaletteComponent,
  createDiagramNote,
  createDiagramContainer,
  copySelectedNotesToClipboard,
  pasteCopiedNotes,
} = useModelDiagramInstances({
  state,
  activeDiagram,
  activeNotationId,
  isDiagramReadOnly,
  directoryNodeType,
  nodeTypeDefaultDirectoryById,
  selectedModelNodeIds,
  selectedInstanceIds,
  selectedNodeId,
  selectedModelLinkId,
  selectedEdgeInstanceId,
  selectedCanvasElementId,
  editingNoteInstanceId,
  showNoteEditorModal,
  isDirectoryNode,
  isNoteInstance,
  ensureDirectoryPath,
  ensureCompleteSiblingScope,
  getNextTreeOrderForParent,
  treeScopeForParent,
  executeDiagramHistoryCommand,
  markDiagramDirty,
  onDiagramInstancesChanged: invalidateTraceabilityDiagrams,
  markNodeDirty,
  reconcileMaterializedRows: partialStore.reconcileMaterializedRows,
  setUiError,
  t: key => String(t(key)),
})

/**
 * Drop с search-hit: узел может ещё не быть в сторе — материализуем путь, затем add.
 */
const ensureAndAddExistingNode = async (
  modelNodeId: string,
  x: number,
  y: number,
  placement?: { centered: true; snapGridSize?: number | null }
): Promise<void> => {
  const existing = state.value.nodes.find(item => item.id === modelNodeId && !item._isDeleted)
  if (!existing) {
    await lazyTreeSearch.materializeNodePathById(modelNodeId)
    if (lazyTreeSearch.selectionError.value) {
      setUiError(lazyTreeSearch.selectionError.value)
      return
    }
    const loaded = state.value.nodes.find(item => item.id === modelNodeId && !item._isDeleted)
    if (!loaded) {
      setUiError(t('models.nodeNotFound'))
      return
    }
  }
  addExistingNodeToDiagram(modelNodeId, x, y, placement)
}

const handleBindNodeComponent = (componentId: string): void => {
  if (isDiagramReadOnly.value) return
  const diagram = activeDiagram.value
  const instanceId = selectedNodeInstanceId.value
  const node = selectedNode.value
  const instance = instanceId
    ? diagram?.parsedAttrs.instances.nodes.find(item => item.id === instanceId)
    : null
  const beforeNode = node ? clonePlainDeep(node.parsedAttrs) : null
  const beforeInstance = instance
    ? clonePlainDeep({
        width: instance.width,
        height: instance.height,
        attrs: instance.attrs,
      })
    : null

  if (instanceId) {
    bindInstanceComponent(instanceId, componentId)
  } else if (node) {
    bindNodeComponent(node, componentId)
  } else {
    return
  }

  const nodeId = node?.id
  const afterNode = node ? clonePlainDeep(node.parsedAttrs) : null
  const afterInstance = instance
    ? clonePlainDeep({
        width: instance.width,
        height: instance.height,
        attrs: instance.attrs,
      })
    : null
  const diagramId = diagram?.id
  commitDiagramHistory({
    execute: () => {
      const n = nodeId ? state.value.nodes.find(item => item.id === nodeId) : null
      if (n && afterNode) n.parsedAttrs = clonePlainDeep(afterNode)
      if (diagramId && instanceId && afterInstance) {
        applyNodeInstanceStyleSnapshot(diagramId, instanceId, afterInstance)
      }
      if (n) markNodeDirty(n.id)
    },
    undo: () => {
      const n = nodeId ? state.value.nodes.find(item => item.id === nodeId) : null
      if (n && beforeNode) n.parsedAttrs = clonePlainDeep(beforeNode)
      if (diagramId && instanceId && beforeInstance) {
        applyNodeInstanceStyleSnapshot(diagramId, instanceId, beforeInstance)
      }
      if (n) markNodeDirty(n.id)
    },
  })
}

const bindLinkRelationFromPanel = (relationId: string): void => {
  const link = selectedLink.value
  if (!link || isDiagramReadOnly.value) return
  const before = clonePlainDeep(link.parsedAttrs)
  bindLinkRelation(link, relationId)
  const after = clonePlainDeep(link.parsedAttrs)
  const linkId = link.id
  commitDiagramHistory({
    execute: () => {
      const row = state.value.links.find(item => item.id === linkId)
      if (!row) return
      row.parsedAttrs = clonePlainDeep(after)
      markLinkDirty(row.id)
    },
    undo: () => {
      const row = state.value.links.find(item => item.id === linkId)
      if (!row) return
      row.parsedAttrs = clonePlainDeep(before)
      markLinkDirty(row.id)
    },
  })
}

const bindLinkRelation = (
  link: EditorLink,
  relationId: string,
  options?: { markDirty?: boolean }
) => {
  const notationId = activeNotationId.value
  if (!notationId) return
  link.parsedAttrs.notationRelations[notationId] = { relationId }
  if (!link.parsedAttrs.relationProperties[notationId])
    link.parsedAttrs.relationProperties[notationId] = {}
  if (!link.parsedAttrs.relationProperties[notationId][relationId]) {
    link.parsedAttrs.relationProperties[notationId][relationId] = {}
  }
  const relation = state.value.relations.find(
    item => item.id === relationId && item.notationId === notationId
  )
  if (relation) {
    applyDefaultCustomPropertyValuesFromAttrs(
      link.parsedAttrs.relationProperties[notationId][relationId]!,
      relation.attrs
    )
  }
  const linkType = state.value.linkTypes.find(item => item.id === link.linkTypeId)
  if (linkType) {
    applyDefaultCustomPropertyValuesFromAttrs(link.parsedAttrs.typeProperties, linkType.attrs, {
      skipSystem: true,
    })
  }
  if (options?.markDirty ?? true) {
    markLinkDirty(link.id)
  }
}

const {
  showRelationChoiceModal,
  relationChoiceOptions,
  showReuseLinkModal,
  reuseLinkOptions,
  startConnectNodes,
  connectNodeToEdge,
  reconnectEdgeToHost,
  finalizeConnection,
  handleCreateNewLinkFromReuseModal,
  handleRequestAutoLink,
  handleRequestBoundaryAutoLink,
  handleSelectExistingLink,
  placeTraceLinkOnDiagram,
  canConnect,
} = useModelDiagramConnections({
  state,
  activeDiagram,
  activeNotationId,
  defaultEdgeType,
  isRelationRulesLoading: isActiveNotationRulesLoading,
  isDiagramReadOnly,
  isDiagramNoteModelNodeId,
  isDiagramContainerModelNodeId,
  isEdgeAnchorModelNodeId,
  isDirectoryNode,
  isDirectoryNoteInstanceId,
  executeDiagramHistoryCommand,
  markDiagramDirty,
  markLinkDirty,
  reconcileMaterializedRows: partialStore.reconcileMaterializedRows,
  bindLinkRelation,
  setUiError,
  t: key => String(t(key)),
  selectedModelLinkId,
  selectedEdgeInstanceId,
  selectedCanvasElementId,
})

const reuseLinkModalOptions = computed(() =>
  reuseLinkOptions.value.map(link => ({
    id: link.id,
    linkTypeName: getLinkTypeName(link.linkTypeId),
    customProperties: getReuseLinkCustomProperties(link),
  }))
)

const markNodeDeleted = (nodeId: string) => {
  const node = state.value.nodes.find(item => item.id === nodeId)
  if (!node) return

  for (const diagram of state.value.diagrams) {
    if (diagram._isDeleted) continue
    const removedInstanceIds = new Set(
      diagram.parsedAttrs.instances.nodes
        .filter(instance => instance.modelNodeId === nodeId)
        .map(instance => instance.id)
    )
    if (removedInstanceIds.size === 0) continue

    diagram.parsedAttrs.instances.nodes = diagram.parsedAttrs.instances.nodes.filter(
      instance => !removedInstanceIds.has(instance.id)
    )
    diagram.parsedAttrs.instances.edges = diagram.parsedAttrs.instances.edges.filter(
      edge =>
        !removedInstanceIds.has(edge.sourceInstanceId) &&
        !removedInstanceIds.has(edge.targetInstanceId)
    )
    markDiagramDirty(diagram.id)
  }

  if (node._isNew) {
    state.value.nodes = state.value.nodes.filter(item => item.id !== nodeId)
  } else {
    node._isDeleted = true
    node._isDirty = true
    markNodeDirty(node.id)
  }
  for (const link of [...state.value.links]) {
    if (link.sourceId === nodeId || link.targetId === nodeId) {
      markLinkDeleted(link.id)
    }
  }
  partialStore.reconcileMaterializedRows([treeScopeForParent(node.parentNodeId ?? null)])
  state.value.diagrams.forEach(diagram => {
    if (diagram.nodeId !== nodeId) return
    if (diagram._isNew) {
      diagram._isDeleted = true
    } else {
      diagram._isDeleted = true
      diagram._isDirty = true
    }
  })
  invalidateTraceabilityDiagrams()

  selectedModelNodeIds.value = selectedModelNodeIds.value.filter(id => id !== nodeId)
  if (selectedNodeId.value === nodeId) selectedNodeId.value = null
}

const markDiagramDeleted = (diagramId: string) => {
  const row = state.value.diagrams.find(item => item.id === diagramId)
  if (!row) return
  const deletedCanvasNodeIds = canvasModelNodeIds(row.parsedAttrs.instances)
  if (row._isNew) {
    state.value.diagrams = state.value.diagrams.filter(item => item.id !== diagramId)
  } else {
    row._isDeleted = true
    row._isDirty = true
  }
  invalidateTraceabilityDiagrams()
  if (selectedDiagramId.value === diagramId) selectedDiagramId.value = null

  const remainingCanvasNodeIds = state.value.diagrams
    .filter(diagram => diagram.id !== diagramId && !diagram._isDeleted)
    .flatMap(diagram => canvasModelNodeIds(diagram.parsedAttrs.instances))
  const untypedNodeTypeIds = new Set(
    state.value.nodeTypes.filter(type => isUntypedTypeName(type.name)).map(type => type.id)
  )
  for (const nodeId of orphanedUntypedNodeIds({
    deletedCanvasNodeIds,
    remainingCanvasNodeIds,
    nodes: state.value.nodes,
    untypedNodeTypeIds,
  })) {
    markNodeDeleted(nodeId)
  }
}

const markLinkDeleted = (linkId: string) => {
  const row = state.value.links.find(item => item.id === linkId)
  if (!row) return

  if (row._isNew) {
    state.value.links = state.value.links.filter(item => item.id !== linkId)
  } else {
    row._isDeleted = true
    row._isDirty = true
    markLinkDirty(row.id)
  }
  partialStore.reconcileMaterializedRows([])

  if (selectedModelLinkId.value === linkId) {
    selectedModelLinkId.value = null
    selectedEdgeInstanceId.value = null
  }
  if (selectedCanvasElementId.value?.startsWith('edge-')) selectedCanvasElementId.value = null
}

const saveWithValidation = async (): Promise<boolean> => {
  if (isSaving.value) return false

  // Show toast immediately — snapshot load/validation/lock/flush can block for a while.
  startSave()
  isPreparingValidation.value = true
  saveProgress.value = t('models.savePreparingValidation')
  await nextTick()
  await yieldToUiPaint()

  try {
    const prepared = await prepareModelSaveValidation({
      state: state.value,
      activeDiagram: activeDiagram.value?.parsedAttrs,
      t: (key, params) => String(t(key, params ?? {})),
    })
    if (!prepared.ok) {
      setUiError(prepared.error)
      return false
    }

    const audit = runModelSaveAudit(state.value)
    if (audit.blocked) {
      saveAuditBlocked.value = true
      saveAuditIssues.value = audit.issues
      saveAuditNodeNames.value = Object.fromEntries(
        state.value.nodes.filter(n => !n._isDeleted).map(n => [n.id, n.name])
      )
      saveAuditOpen.value = true
      // Let the dialog render and the toast state settle before returning.
      isPreparingValidation.value = false
      return false
    }
    saveAuditBlocked.value = false

    isPreparingValidation.value = false
    saveProgress.value = t('common.saving')
    // Проверить, что лок ещё наш, до начала сохранения
    const lockOk = await verifyLockBeforeSave()
    if (!lockOk) {
      setUiError(t('models.diagramLockLostSaveBlocked'))
      return false
    }

    diagramHistoryBatcher.flush()
    diagramCanvasRef.value?.flushCanvasState()
    await nextTick()
    const ok = await saveChanges()
    if (ok) {
      oefDetachedSnapshot.invalidateAfterRemoteSync()
      diagramCanvasRef.value?.resetHistory()
      if (activeDiagram.value?.id && diagramRenderer.value) {
        void uploadDiagramPreview()
      }
    }
    return ok
  } finally {
    isPreparingValidation.value = false
    if (isSaving.value) finishSave()
  }
}

const rerunAudit = (): void => {
  const audit = runModelSaveAudit(state.value)
  saveAuditIssues.value = audit.issues
  saveAuditBlocked.value = audit.blocked
  saveAuditNodeNames.value = Object.fromEntries(
    state.value.nodes.filter(n => !n._isDeleted).map(n => [n.id, n.name])
  )
}

const handleSaveAuditApplyFix = (fix: SaveAuditFix): void => {
  applySaveAuditFix(state.value, fix)
  rerunAudit()
  if (!saveAuditBlocked.value) {
    saveAuditOpen.value = false
    void saveWithValidation()
  }
}

const handleSaveAuditSave = (): void => {
  saveAuditOpen.value = false
  void saveWithValidation()
}

const handleSaveAuditClose = (): void => {
  saveAuditOpen.value = false
}

const handleSaveAuditFindInTree = (nodeId: string): void => {
  saveAuditOpen.value = false
  void focusModelNodeInTree(nodeId)
}

watch(
  () => activeDiagram.value?.id ?? null,
  diagramId => {
    diagramHistoryBatcher.drop()
    if (!diagramId) {
      selectedCanvasElementId.value = null
    }
  }
)

const setDiagramAttrs = (next: DiagramAttrs, options?: { dirty?: boolean }) => {
  const diagram = activeDiagram.value
  if (!diagram) return
  if (isDiagramReadOnly.value) return
  syncLinkEndpointsFromDiagram({
    prevDiagramAttrs: diagram.parsedAttrs,
    nextDiagramAttrs: next,
    links: state.value.links,
    markLinkDirty,
    isDiagramOnlyEdgeModelLinkId,
  })

  const idx = state.value.diagrams.findIndex(d => d.id === diagram.id && !d._isDeleted)
  if (idx >= 0) {
    const diagrams = [...state.value.diagrams]
    const current = diagrams[idx]
    if (!current) return
    const keepDirty = options?.dirty === false ? false : true
    diagrams[idx] = {
      ...current,
      parsedAttrs: next,
      ...(keepDirty ? (current._isNew ? {} : { _isDirty: true }) : { _isDirty: false }),
    }
    state.value.diagrams = diagrams
    if (keepDirty) scheduleDraftSave()
  } else if (options?.dirty !== false) {
    markDiagramDirty(diagram.id)
  }
}

const handleReconnectEdge = (
  edgeInstanceId: string,
  endpoint: 'start' | 'end',
  newInstanceId: string,
  portId?: string,
  outlineParam?: number
) => {
  const diagram = activeDiagram.value
  if (!diagram) return

  const edgeInst = diagram.parsedAttrs.instances.edges.find(edge => edge.id === edgeInstanceId)
  if (!edgeInst) return

  const newNodeInstance = diagram.parsedAttrs.instances.nodes.find(n => n.id === newInstanceId)
  if (!newNodeInstance) return

  const prevSourceId = edgeInst.sourceInstanceId
  const prevTargetId = edgeInst.targetInstanceId
  const prevAttrs = edgeInst.attrs ? deepClone(edgeInst.attrs) : undefined

  const link = !isDiagramOnlyEdgeModelLinkId(edgeInst.modelLinkId)
    ? state.value.links.find(l => l.id === edgeInst.modelLinkId && !l._isDeleted)
    : null

  const prevInstanceId = endpoint === 'start' ? prevSourceId : prevTargetId
  const prevInstance = diagram.parsedAttrs.instances.nodes.find(n => n.id === prevInstanceId)
  const prevModelNodeId = prevInstance?.modelNodeId
  const newModelNodeId = newNodeInstance.modelNodeId

  const prevLinkSourceId = link?.sourceId
  const prevLinkTargetId = link?.targetId

  executeDiagramHistoryCommand({
    execute: () => {
      if (endpoint === 'start') {
        edgeInst.sourceInstanceId = newInstanceId
        if (!edgeInst.attrs) edgeInst.attrs = {}
        if (portId !== undefined) edgeInst.attrs.fromPortId = portId
        else delete edgeInst.attrs.fromPortId
        if (outlineParam !== undefined) edgeInst.attrs.fromOutlineParam = outlineParam
        else delete edgeInst.attrs.fromOutlineParam
      } else {
        edgeInst.targetInstanceId = newInstanceId
        if (!edgeInst.attrs) edgeInst.attrs = {}
        if (portId !== undefined) edgeInst.attrs.toPortId = portId
        else delete edgeInst.attrs.toPortId
        if (outlineParam !== undefined) edgeInst.attrs.toOutlineParam = outlineParam
        else delete edgeInst.attrs.toOutlineParam
      }
      if (Object.keys(edgeInst.attrs).length === 0) delete edgeInst.attrs

      if (link && prevModelNodeId !== newModelNodeId) {
        if (endpoint === 'start') {
          link.sourceId = newModelNodeId
        } else {
          link.targetId = newModelNodeId
        }
        markLinkDirty(link.id)
      }

      markDiagramDirty(diagram.id)
    },
    undo: () => {
      edgeInst.sourceInstanceId = prevSourceId
      edgeInst.targetInstanceId = prevTargetId
      edgeInst.attrs = prevAttrs ? deepClone(prevAttrs) : undefined

      if (link && prevLinkSourceId !== undefined && prevLinkTargetId !== undefined) {
        link.sourceId = prevLinkSourceId
        link.targetId = prevLinkTargetId
        markLinkDirty(link.id)
      }

      markDiagramDirty(diagram.id)
    },
  })
}

const handleFindInTree = async (modelNodeId: string) => {
  selectedNodeId.value = modelNodeId
  await nextTick()
  await focusModelNodeInTree(modelNodeId)
}

const handleTraceabilityFocusNode = (modelNodeId: string) => {
  const diagram = activeDiagram.value
  if (!diagram) return
  const hasNodeOnDiagram = diagram.parsedAttrs.instances.nodes.some(
    instance => instance.modelNodeId === modelNodeId
  )
  if (!hasNodeOnDiagram) return

  selectedModelLinkId.value = null
  selectedEdgeInstanceId.value = null
  selectedInstanceIds.value = []
  selectedModelNodeIds.value = [modelNodeId]

  nextTick(() => {
    diagramCanvasRef.value?.zoomToSelection()
  })
}

const handleTraceabilityAddNodeToDiagram = (modelNodeId: string): void => {
  if (!canDragTraceabilityNodeToDiagram(modelNodeId).allowed) return
  diagramCanvasRef.value?.addExistingNodeAtViewportCenter(modelNodeId)
}

const handleTreeSelectNode = (nodeId: string) => {
  selectedNodeId.value = nodeId
  if (!selectionSyncEnabled.value) return
  selectedModelLinkId.value = null
  selectedEdgeInstanceId.value = null
  selectedInstanceIds.value = []
  selectedModelNodeIds.value = [nodeId]
  nextTick(() => {
    diagramCanvasRef.value?.zoomToSelection()
  })
}

const handleCanvasSelectNodes = (modelNodeIds: string[]) => {
  selectedModelNodeIds.value = modelNodeIds
  selectedModelLinkId.value = null
  selectedEdgeInstanceId.value = null
  if (!selectionSyncEnabled.value || modelNodeIds.length !== 1) return
  const modelNodeId = modelNodeIds[0]!
  if (
    isDiagramNoteModelNodeId(modelNodeId) ||
    isDiagramContainerModelNodeId(modelNodeId) ||
    isEdgeAnchorModelNodeId(modelNodeId)
  ) {
    selectedNodeId.value = null
    return
  }
  selectedNodeId.value = modelNodeId
  void focusModelNodeInTree(modelNodeId)
}

const toggleSelectionSync = () => {
  selectionSyncEnabled.value = !selectionSyncEnabled.value
  if (!selectionSyncEnabled.value) return

  if (selectedModelNodeIds.value.length === 1) {
    const modelNodeId = selectedModelNodeIds.value[0]!
    selectedNodeId.value = modelNodeId
    void focusModelNodeInTree(modelNodeId)
    return
  }

  if (selectedNodeId.value) {
    selectedModelLinkId.value = null
    selectedEdgeInstanceId.value = null
    selectedModelNodeIds.value = [selectedNodeId.value]
    nextTick(() => {
      diagramCanvasRef.value?.zoomToSelection()
    })
  }
}

const handleNodeLabelChange = (modelNodeId: string, newLabel: string) => {
  const node = state.value.nodes.find(item => item.id === modelNodeId)
  const nextName = newLabel.trim()
  if (!node || !nextName || node.name === nextName) return
  node.name = nextName
  markNodeDirty(node.id)
}

const handleNodePropertyChange = (modelNodeId: string, key: string, value: unknown) => {
  const node = state.value.nodes.find(item => item.id === modelNodeId)
  if (!node) return
  if (Object.is(node.parsedAttrs.typeProperties[key], value)) return
  node.parsedAttrs.typeProperties[key] = value
  markNodeDirty(node.id)
}

/**
 * Edge label-template popover commit: writes every `${placeholder}` value into the
 * diagram-scoped relation property bag of the edge instance (panel write path) and
 * records a single undo entry — see commitEdgeTemplatePropertyChanges.
 */
const handleEdgeTemplatePropsCommit = (
  modelLinkId: string,
  edgeInstanceId: string,
  changes: Record<string, unknown>
) => {
  const diagram = activeDiagram.value
  if (!diagram || isDiagramReadOnly.value) return
  if (Object.keys(changes).length === 0) return
  const link = state.value.links.find(item => item.id === modelLinkId && !item._isDeleted)
  if (!link) return
  const notationId = activeNotationId.value
  if (!notationId) return
  const relationId = link.parsedAttrs.notationRelations[notationId]?.relationId
  if (!relationId) return
  commitEdgeTemplatePropertyChanges({
    diagramId: diagram.id,
    diagram: diagram.parsedAttrs,
    modelLinkId,
    notationId,
    relationId,
    edgeInstanceId,
    changes,
    linkAttrsFallback: link.parsedAttrs,
    markDiagramDirty,
    recordDiagramHistory,
    applyEdgeInstanceStyleSnapshot,
  })
}

const removeNodesFromCurrentDiagramByInstances = (instanceIds: string[]) => {
  const diagram = activeDiagram.value
  if (!diagram || instanceIds.length === 0) return

  const instanceIdSet = new Set(instanceIds)
  const removedNodes = diagram.parsedAttrs.instances.nodes
    .filter(nodeInst => instanceIdSet.has(nodeInst.id))
    .map(nodeInst => JSON.parse(JSON.stringify(nodeInst)))
  const removedInstanceIds = new Set(removedNodes.map(nodeInst => nodeInst.id))
  if (removedInstanceIds.size === 0) return

  const removedEdges = diagram.parsedAttrs.instances.edges
    .filter(
      edgeInst =>
        removedInstanceIds.has(edgeInst.sourceInstanceId) ||
        removedInstanceIds.has(edgeInst.targetInstanceId)
    )
    .map(edgeInst => JSON.parse(JSON.stringify(edgeInst)))

  const applyRemoval = () => {
    diagram.parsedAttrs.instances.nodes = diagram.parsedAttrs.instances.nodes.filter(
      nodeInst => !removedInstanceIds.has(nodeInst.id)
    )
    diagram.parsedAttrs.instances.edges = diagram.parsedAttrs.instances.edges.filter(
      edgeInst => !removedEdges.some(removed => removed.id === edgeInst.id)
    )
    selectedModelNodeIds.value = []
    selectedInstanceIds.value = []
    selectedCanvasElementId.value = null
    markDiagramDirty(diagram.id)
    invalidateTraceabilityDiagrams()
  }

  const restoreRemoved = () => {
    const existingNodeIds = new Set(
      diagram.parsedAttrs.instances.nodes.map(nodeInst => nodeInst.id)
    )
    for (const nodeInst of removedNodes) {
      if (!existingNodeIds.has(nodeInst.id)) {
        diagram.parsedAttrs.instances.nodes.push(JSON.parse(JSON.stringify(nodeInst)))
      }
    }

    const existingEdgeIds = new Set(
      diagram.parsedAttrs.instances.edges.map(edgeInst => edgeInst.id)
    )
    for (const edgeInst of removedEdges) {
      if (!existingEdgeIds.has(edgeInst.id)) {
        diagram.parsedAttrs.instances.edges.push(JSON.parse(JSON.stringify(edgeInst)))
      }
    }

    markDiagramDirty(diagram.id)
    invalidateTraceabilityDiagrams()
  }

  const history = diagramInteractionManager.value?.history
  if (history && typeof history.execute === 'function') {
    history.execute({
      execute: applyRemoval,
      undo: restoreRemoved,
    })
    return
  }

  applyRemoval()
}

const removeNodesFromCurrentDiagram = (modelNodeIds: string[]) => {
  const diagram = activeDiagram.value
  if (!diagram || modelNodeIds.length === 0) return

  const selectedSet = new Set(modelNodeIds)
  const removedNodes = diagram.parsedAttrs.instances.nodes
    .filter(nodeInst => selectedSet.has(nodeInst.modelNodeId))
    .map(nodeInst => JSON.parse(JSON.stringify(nodeInst)))
  const removedInstanceIds = new Set(removedNodes.map(nodeInst => nodeInst.id))
  if (removedInstanceIds.size === 0) return

  const removedEdges = diagram.parsedAttrs.instances.edges
    .filter(
      edgeInst =>
        removedInstanceIds.has(edgeInst.sourceInstanceId) ||
        removedInstanceIds.has(edgeInst.targetInstanceId)
    )
    .map(edgeInst => JSON.parse(JSON.stringify(edgeInst)))

  const applyRemoval = () => {
    diagram.parsedAttrs.instances.nodes = diagram.parsedAttrs.instances.nodes.filter(
      nodeInst => !removedInstanceIds.has(nodeInst.id)
    )
    diagram.parsedAttrs.instances.edges = diagram.parsedAttrs.instances.edges.filter(
      edgeInst => !removedEdges.some(removed => removed.id === edgeInst.id)
    )
    selectedModelNodeIds.value = []
    selectedInstanceIds.value = []
    selectedCanvasElementId.value = null
    markDiagramDirty(diagram.id)
    invalidateTraceabilityDiagrams()
  }

  const restoreRemoved = () => {
    const existingNodeIds = new Set(
      diagram.parsedAttrs.instances.nodes.map(nodeInst => nodeInst.id)
    )
    for (const nodeInst of removedNodes) {
      if (!existingNodeIds.has(nodeInst.id)) {
        diagram.parsedAttrs.instances.nodes.push(JSON.parse(JSON.stringify(nodeInst)))
      }
    }

    const existingEdgeIds = new Set(
      diagram.parsedAttrs.instances.edges.map(edgeInst => edgeInst.id)
    )
    for (const edgeInst of removedEdges) {
      if (!existingEdgeIds.has(edgeInst.id)) {
        diagram.parsedAttrs.instances.edges.push(JSON.parse(JSON.stringify(edgeInst)))
      }
    }

    markDiagramDirty(diagram.id)
    invalidateTraceabilityDiagrams()
  }

  const history = diagramInteractionManager.value?.history
  if (history && typeof history.execute === 'function') {
    history.execute({
      execute: applyRemoval,
      undo: restoreRemoved,
    })
    return
  }

  applyRemoval()
}

const {
  showLinkDeleteModal,
  showNodeDeleteModal,
  showDiagramDeleteModal,
  showDiagramSwitchModal,
  pendingDiagramSwitchId,
  pendingDiagramAction,
  nodeDeleteConfirmMessage,
  pendingDeleteDiagramName,
  allowRemoveLinkFromModel,
  openNodeDeleteDialog,
  cancelNodeDelete,
  confirmNodeDelete,
  openDiagramDeleteDialog,
  cancelDiagramDelete,
  confirmDiagramDelete,
  cancelLinkDelete,
  removeLinkFromCurrentDiagram,
  removeLinkFromModel,
  handleRequestDeleteNodeFromDiagram,
  handleRequestDeleteLink,
  cancelDiagramSwitch,
  requestDiagramSwitch,
  switchDiagramWithoutSave,
  closeDiagramWithoutSave,
  shouldSkipDeleteHotkey,
  onDeleteKeydown,
} = useModelEditorEntityDelete({
  state,
  activeDiagram,
  selectedDiagramId,
  isDiagramReadOnly,
  t: (key, params) => String(t(key, params ?? {})),
  setUiError,
  discardUnsavedChanges,
  applyDiagramSelection,
  markNodeDeleted,
  markDiagramDeleted,
  markLinkDeleted,
  markDiagramDirty,
  removeNodesFromCurrentDiagram,
  removeNodesFromCurrentDiagramByInstances,
  isDiagramOnlyEdgeModelLinkId,
  isUntypedModelLinkId,
  selectedModelNodeIds,
  selectedInstanceIds,
  selectedModelLinkId,
  selectedEdgeInstanceId,
  selectedCanvasElementId,
  diagramInteractionManager,
  isNoteInstance,
  isContainerInstance,
  isEdgeAnchorInstance,
  isDiagramNoteModelNodeId,
  isDiagramContainerModelNodeId,
  isEdgeAnchorModelNodeId,
  copySelectedNotesToClipboard,
  pasteCopiedNotes,
})

const nodeDeleteWarning = ref<string | null>(null)

const deleteNodeFromTree = (nodeId: string) => {
  const node = state.value.nodes.find(n => n.id === nodeId)
  if (
    node?.parsedAttrs.dpc?.autoCreated === true ||
    node?.parsedAttrs.typeProperties?.autoCreated === true
  ) {
    return // авто-созданные не удаляются из дерева (пункт меню уже скрыт — страховка)
  }
  const usage = collectNodeDiagramUsage(state.value.diagrams, [nodeId])
  const usedOn = usage.get(nodeId)?.length ?? 0
  // Решение 2026-09-27: предупреждение при использовании хотя бы на одной диаграмме
  // (удаление из дерева делается вне контекста конкретной диаграммы — любая схема «другая»).
  if (usedOn > 0) {
    nodeDeleteWarning.value = t('models.nodeUsedOnDiagrams', { count: usedOn })
  } else {
    nodeDeleteWarning.value = null
  }
  openNodeDeleteDialog([nodeId], 'tree')
}

const saveAndSwitchDiagram = async () => {
  const action = pendingDiagramAction.value
  if (!action) return
  const ok = await saveWithValidation()
  if (!ok) return
  if (action === 'close') {
    selectedDiagramId.value = null
    selectedModelNodeIds.value = []
    selectedInstanceIds.value = []
    selectedModelLinkId.value = null
    selectedEdgeInstanceId.value = null
    cancelDiagramSwitch()
    return
  }

  const targetDiagramId = pendingDiagramSwitchId.value
  if (!targetDiagramId) {
    cancelDiagramSwitch()
    return
  }
  applyDiagramSelection(targetDiagramId)
  cancelDiagramSwitch()
}

const selectDiagram = (diagramId: string) => {
  if (diagramId === selectedDiagramId.value) return
  if (activeDiagram.value && hasUnsavedChanges.value) {
    requestDiagramSwitch('switch', diagramId)
    return
  }
  applyDiagramSelection(diagramId)
}

/** Открытие из дерева / search-hit: выходим из режима списка hits. */
const handleOpenDiagramFromTree = (diagramId: string) => {
  lazyTreeSearchQuery.value = ''
  selectDiagram(diagramId)
}

const {
  showValidationScriptsModal,
  validationRunPayload,
  openValidationScriptsModal,
  closeValidationScriptsModal,
  handleDiagramScriptQuery,
  handleApplyDiagramScriptCommands,
  handleValidationIssueSelect,
} = useModelEditorScriptRun({
  model,
  state,
  selectedDiagramId,
  activeDiagram,
  isDiagramReadOnly,
  t: (key, params) => String(t(key, params ?? {})),
  setUiError,
  partialStore,
  executeDiagramHistoryCommand,
  markDiagramDirty,
  invalidateTraceabilityDiagrams,
  selectDiagram,
  selectedNodeId,
  selectedModelNodeIds,
  selectedModelLinkId,
  focusTreeNode: nodeId => treePanelRef.value?.focusNode?.(nodeId),
})

const boundaryRelationIds = (notationId: string): Set<string> =>
  new Set(
    state.value.relations
      .filter(
        relation =>
          relation.notationId === notationId &&
          hasSystemBooleanDefault(
            parseEntityAttrs(relation.attrs ?? null).customProperties,
            'boundary'
          )
      )
      .map(relation => relation.id)
  )

const guestBoundaryLinks = (guestModelNodeId: string, hostModelNodeId?: string | null) => {
  const notationId = activeNotationId.value
  if (!notationId) return []
  return listBoundaryLinksToGuest({
    links: state.value.links,
    boundaryRelationIds: boundaryRelationIds(notationId),
    notationId,
    guestModelNodeId,
    hostModelNodeId,
  })
}

const removeBoundaryLinkEdges = (linkId: string, guestInstanceId: string): void => {
  for (const diagram of state.value.diagrams) {
    if (diagram._isDeleted) continue
    const initial = diagram.parsedAttrs.instances.edges.length
    diagram.parsedAttrs.instances.edges = diagram.parsedAttrs.instances.edges.filter(
      edge =>
        !(
          edge.modelLinkId === linkId &&
          (edge.targetInstanceId === guestInstanceId || edge.sourceInstanceId === guestInstanceId)
        )
    )
    if (diagram.parsedAttrs.instances.edges.length !== initial) {
      markDiagramDirty(diagram.id)
    }
  }
}

const handleRequestBoundaryDetach = (
  guestModelNodeId: string,
  guestInstanceId: string,
  oldHostModelNodeId?: string | null
) => {
  if (isDiagramReadOnly.value) return
  for (const link of guestBoundaryLinks(guestModelNodeId, oldHostModelNodeId)) {
    removeBoundaryLinkEdges(link.id, guestInstanceId)
    markLinkDeleted(link.id)
  }
}

const handleRequestBoundaryRebind = (
  guestModelNodeId: string,
  guestInstanceId: string,
  newHostModelNodeId: string,
  _newHostInstanceId: string,
  oldHostModelNodeId?: string | null
) => {
  if (isDiagramReadOnly.value) return
  const diagram = activeDiagram.value
  if (!diagram) return

  const linksOnNewHost = guestBoundaryLinks(guestModelNodeId, newHostModelNodeId)
  const linksOnOldHost = guestBoundaryLinks(guestModelNodeId, oldHostModelNodeId)
  const linksToKeep = linksOnNewHost.length > 0 ? linksOnNewHost : linksOnOldHost
  if (linksToKeep.length === 0) return

  if (linksOnNewHost.length > 0) {
    for (const link of linksOnOldHost) {
      if (linksOnNewHost.some(item => item.id === link.id)) continue
      removeBoundaryLinkEdges(link.id, guestInstanceId)
      markLinkDeleted(link.id)
    }
  } else {
    for (const link of linksOnOldHost) {
      if (link.sourceId === newHostModelNodeId) continue
      link.sourceId = newHostModelNodeId
      markLinkDirty(link.id)
    }
  }

  const keepIds = new Set(linksToKeep.map(link => link.id))
  const beforeEdges = diagram.parsedAttrs.instances.edges.length
  diagram.parsedAttrs.instances.edges = diagram.parsedAttrs.instances.edges.filter(
    edge => !keepIds.has(edge.modelLinkId)
  )
  if (diagram.parsedAttrs.instances.edges.length !== beforeEdges) {
    markDiagramDirty(diagram.id)
  }
}

// Document modal composable — initialized after all dependencies
const {
  showDocModal,
  docModalTitle,
  docModalFileId,
  handleOpenModelDoc,
  handleOpenNodeDoc,
  handleOpenDiagramDoc,
  handleOpenDocumentFromBadge,
  handleCreateDocumentForProperty,
  handleDocSaved,
  handleDocModalClose,
} = useDocumentModal({
  model,
  state,
  selectedDiagramId,
  selectedNode,
  activeNotationId,
  nodeBindingComponentId,
  documentsFromApi,
  markModelDirty,
  markNodeDirty,
  markDiagramDirty,
  setNodeScopedValue,
  setNodeTypePropertyValue,
  t,
  onDocLinkFailed: (message: string) => setUiError(t('models.docLinkRegisterFailed', { message })),
})

const handleCanvasContextChange = (ctx: {
  renderer: DiagramRenderer | null
  interactionManager: InteractionManager | null
}) => {
  diagramRenderer.value = ctx.renderer
  diagramInteractionManager.value = ctx.interactionManager
}

const showDiagramJson = ref(false)
const diagramJsonContent = ref('')

const openDiagramJson = () => {
  const diagram = activeDiagram.value
  if (!diagram) return
  diagramJsonContent.value = JSON.stringify(diagram.parsedAttrs, null, 2)
  showDiagramJson.value = true
}

const copyDiagramJson = () => {
  navigator.clipboard.writeText(diagramJsonContent.value)
}

function openDiagramCopyWizard(diagramId: string): void {
  sourceDiagramIdForCopy.value = diagramId
  showDiagramCopyWizard.value = true
}

function handleDiagramCopyCommitted(payload: { targetModelId: string; diagramId: string }): void {
  showDiagramCopyWizard.value = false
  sourceDiagramIdForCopy.value = ''
  if (diagramCopySuccessTimer) clearTimeout(diagramCopySuccessTimer)
  diagramCopySuccess.value = true
  diagramCopySuccessTimer = setTimeout(() => {
    diagramCopySuccess.value = false
    diagramCopySuccessTimer = null
  }, 5000)
  void router.push({
    name: 'model-editor',
    params: { id: payload.targetModelId },
    query: { diagramId: payload.diagramId },
  })
}

const router = useRouter()
const route = useRoute()

const { handleToolbarAction } = useModelEditorToolbarActions({
  isSaving,
  activeDiagram,
  saveWithValidation,
  state,
  selectedDiagramId,
  diagramHistoryBatcher,
  diagramCanvasRef,
  isDiagramReadOnly,
  layoutPreviewBefore,
  showLayoutPreviewModal,
  gridVisible,
  miniMapVisible,
  snapEnabled,
  alignEnabled,
  rulersEnabled,
  attachToOutlineEnabled,
  edgeEditPointsEnabled,
  floatingStyleEnabled,
  commentsVisible,
  autoLinkInGroups,
  lockAnchorsEnabled,
  diagramNavigationOnlyMode,
  exportActiveDiagramAsPng,
  exportActiveDiagramAsSvg,
  showDiagramImageShareModal,
  model,
  router,
  setUiError,
  t: (key, params) => String(t(key, params ?? {})),
  canInspectDiagramJson,
  oefDetachedSnapshot,
  showImportWizard,
  downloadModelPackage,
  openValidationScriptsModal,
  hasUnsavedChanges,
  requestDiagramSwitch,
  closeDiagramWithoutSave,
  selectedModelNodeIds,
  selectedInstanceIds,
  selectedModelLinkId,
  selectedEdgeInstanceId,
  checkPermission,
  openDiagramJson,
  modelRootDocumentFileId,
  handleOpenModelDoc,
  handleOpenDiagramDoc,
  focusDiagramInTree: async diagramId => {
    await treePanelRef.value?.focusDiagram?.(diagramId)
  },
})

const routeModelId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
const routeDiagramId = computed(() =>
  typeof route.query.diagramId === 'string' ? route.query.diagramId : ''
)
const routeNodeId = computed(() =>
  typeof route.query.nodeId === 'string' ? route.query.nodeId : ''
)
const routeLinkId = computed(() =>
  typeof route.query.linkId === 'string' ? route.query.linkId : ''
)
const routeIntegrity = computed(() => route.query.integrity === '1')
const routeIntegrityInstance = computed(() =>
  typeof route.query.integrityInstance === 'string' ? route.query.integrityInstance : null
)
const integrityModeActive = computed(
  () => routeIntegrity.value && routeDiagramId.value === (selectedDiagramId.value ?? '')
)
const integrityHighlight = useDiagramIntegrityHighlight({
  modelId: routeModelId,
  diagramId: selectedDiagramId,
  enabled: integrityModeActive,
  focusInstanceId: routeIntegrityInstance,
})
type IntegrityPopoverState = {
  instanceId: string
  lines: string[]
  repair: Exclude<IntegrityRepairKind, 'none'> | null
}
const integrityPopover = ref<IntegrityPopoverState | null>(null)

function repairKindForCodes(codes: string[]): IntegrityRepairKind {
  const kinds = codes.map(integrityRepairKind)
  if (kinds.includes('remove-node')) return 'remove-node'
  if (kinds.includes('remove-edge')) return 'remove-edge'
  if (kinds.includes('realign-edge')) return 'realign-edge'
  if (kinds.includes('dedupe-instance')) return 'dedupe-instance'
  return 'none'
}

function openIntegrityPopover(instanceId: string, targetType: 'node' | 'edge'): void {
  focusCommentInstance(instanceId, targetType)
  const nodeIds = new Set(
    (activeDiagram.value?.parsedAttrs.instances.nodes ?? []).map(node => node.id)
  )
  const marker = groupIntegrityMarkers(integrityHighlight.issues.value, nodeIds).find(
    item => item.instanceId === instanceId
  )
  if (!marker) {
    integrityPopover.value = null
    return
  }
  const kind = repairKindForCodes(marker.codes)
  const offer = canOfferIntegrityRepair({
    readOnly: isDiagramReadOnly.value,
    navigationOnly: diagramNavigationOnlyMode.value,
  })
  let repair: IntegrityPopoverState['repair'] = null
  if (offer && (kind === 'remove-node' || kind === 'remove-edge' || kind === 'dedupe-instance')) {
    repair = kind
  } else if (offer && kind === 'realign-edge' && activeDiagram.value) {
    const edge = activeDiagram.value.parsedAttrs.instances.edges.find(item => item.id === instanceId)
    const link = state.value.links.find(item => item.id === edge?.modelLinkId && !item._isDeleted)
    const plain = clonePlainDeep(activeDiagram.value.parsedAttrs)
    if (
      edge &&
      link &&
      realignIntegrityEdge(plain, instanceId, { sourceId: link.sourceId, targetId: link.targetId })
    ) {
      repair = 'realign-edge'
    }
  }
  integrityPopover.value = {
    instanceId,
    lines: marker.codes.map(code => integrityCopy(code, t, code).title),
    repair,
  }
}

function applyIntegrityRepair(): void {
  const pop = integrityPopover.value
  const diagram = activeDiagram.value
  if (!pop?.repair || !diagram) return
  if (
    !canOfferIntegrityRepair({
      readOnly: isDiagramReadOnly.value,
      navigationOnly: diagramNavigationOnlyMode.value,
    })
  ) {
    return
  }
  const before = clonePlainDeep(diagram.parsedAttrs)
  let next: DiagramAttrs | null
  if (pop.repair === 'remove-node') next = removeIntegrityNode(before, pop.instanceId)
  else if (pop.repair === 'remove-edge') next = removeIntegrityEdge(before, pop.instanceId)
  else if (pop.repair === 'dedupe-instance') next = dedupeIntegrityInstance(before, pop.instanceId)
  else {
    const edge = before.instances.edges.find(item => item.id === pop.instanceId)
    const link = state.value.links.find(item => item.id === edge?.modelLinkId && !item._isDeleted)
    if (!link) return
    next = realignIntegrityEdge(before, pop.instanceId, {
      sourceId: link.sourceId,
      targetId: link.targetId,
    })
  }
  if (!next) return
  const restored = clonePlainDeep(before)
  const repaired = next
  executeDiagramHistoryCommand({
    execute: () => {
      diagram.parsedAttrs = repaired
      if (pop.repair === 'realign-edge') {
        const edge = repaired.instances.edges.find(item => item.id === pop.instanceId)
        if (edge) {
          diagramCanvasRef.value?.applyIntegrityEdgeEndpoints(
            edge.id,
            edge.sourceInstanceId,
            edge.targetInstanceId
          )
        } else {
          diagramCanvasRef.value?.dropIntegrityEdge(pop.instanceId)
        }
      }
      markDiagramDirty(diagram.id)
    },
    undo: () => {
      diagram.parsedAttrs = clonePlainDeep(restored)
      if (pop.repair === 'realign-edge') {
        const previous = restored.instances.edges.find(edge => edge.id === pop.instanceId)
        if (previous) {
          diagramCanvasRef.value?.applyIntegrityEdgeEndpoints(
            previous.id,
            previous.sourceInstanceId,
            previous.targetInstanceId
          )
        }
      }
      markDiagramDirty(diagram.id)
    },
  })
  integrityPopover.value = null
}

const integrityCanvasMarkers = computed(() => {
  if (!integrityModeActive.value) return []
  const nodeIds = new Set(
    (activeDiagram.value?.parsedAttrs.instances.nodes ?? []).map(node => node.id)
  )
  return groupIntegrityMarkers(integrityHighlight.issues.value, nodeIds).map(marker => ({
    instanceId: marker.instanceId,
    targetType: marker.targetType,
    level: marker.level,
    title: marker.codes.map(code => integrityCopy(code, t, code).title).join('\n'),
  }))
})

let focusedIntegrityInstance: string | null = null
const focusIntegrityInstance = (): void => {
  const instanceId = routeIntegrityInstance.value
  const diagram = activeDiagram.value
  if (!instanceId || !diagram || focusedIntegrityInstance === instanceId) return
  if (!integrityHighlight.issues.value.some(issue => issue.instanceId === instanceId)) return
  const isNode = diagram.parsedAttrs.instances.nodes.some(node => node.id === instanceId)
  const isEdge = diagram.parsedAttrs.instances.edges.some(edge => edge.id === instanceId)
  if (!isNode && !isEdge) return
  focusedIntegrityInstance = instanceId
  focusCommentInstance(instanceId, isNode ? 'node' : 'edge')
  openIntegrityPopover(instanceId, isNode ? 'node' : 'edge')
}

watch(selectedDiagramId, diagramId => {
  if (route.query.integrity !== '1' || !routeDiagramId.value) return
  if (diagramId === routeDiagramId.value) return
  integrityHighlight.clear()
  integrityPopover.value = null
  const query = { ...route.query }
  delete query.integrity
  delete query.integrityInstance
  void router.replace({ query })
})

const applyRouteDiagramSelection = (diagramId: string): void => {
  if (!diagramId) return
  const target = state.value.diagrams.find(
    diagram => diagram.id === diagramId && !diagram._isDeleted
  )
  if (!target) return
  applyDiagramSelection(target.id)
  if (route.query.integrity === '1') {
    void integrityHighlight.load().then(() => focusIntegrityInstance())
  }
}
const applyRouteNodeSelection = (nodeId: string): void => {
  if (!nodeId) return
  selectedNodeId.value = nodeId
  treePanelRef.value?.focusNode?.(nodeId)
}
const applyRouteLinkSelection = (linkId: string): void => {
  if (!linkId) return
  selectedModelLinkId.value = linkId
}
const routeTreeFocusLoading = ref(false)
const routeTreeFocusError = ref<string | null>(null)
const resolveTreeNodePath = async (
  nodeId: string,
  isCurrent: () => boolean
): Promise<string[]> => {
  const localPath = localEditorNodePath(state.value.nodes, nodeId, treeRootNodeId.value)
  if (localPath) return localPath
  const result = await lazyTreeSearch.selectHit({ kind: 'node', id: nodeId }, isCurrent)
  return result.nodePath
}
const focusRouteDiagramInTree = async (
  diagramId: string,
  isCurrent: () => boolean
): Promise<void> => {
  if (!isCurrent()) return
  routeTreeFocusLoading.value = false
  routeTreeFocusError.value = null
  if (!diagramId) return
  const target = state.value.diagrams.find(
    diagram => diagram.id === diagramId && !diagram._isDeleted
  )
  if (!target) return
  const needsTreePath = !!target.nodeId && target.nodeId !== treeRootNodeId.value
  routeTreeFocusLoading.value = true
  routeTreeFocusError.value = null
  try {
    await focusRouteDiagramTree({
      diagramId,
      nodeId: target.nodeId,
      treeRootNodeId: treeRootNodeId.value,
      selectHit: resolveTreeNodePath,
      waitForRender: nextTick,
      expandPath: path => treePanelRef.value?.expandPath?.(path),
      focusDiagram: (id, guard) => treePanelRef.value?.focusDiagram?.(id, guard),
      isCurrent,
    })
  } finally {
    if (isCurrent()) {
      routeTreeFocusLoading.value = false
      routeTreeFocusError.value = needsTreePath ? lazyTreeSearch.selectionError.value : null
    }
  }
}
const focusRouteNodeInTree = async (
  nodeId: string,
  isCurrent: () => boolean
): Promise<void> => {
  if (!isCurrent()) return
  routeTreeFocusLoading.value = false
  routeTreeFocusError.value = null
  if (!nodeId) return
  const needsTreePath = nodeId !== treeRootNodeId.value
  routeTreeFocusLoading.value = true
  routeTreeFocusError.value = null
  try {
    await focusRouteDiagramTree({
      diagramId: nodeId,
      nodeId,
      treeRootNodeId: treeRootNodeId.value,
      selectHit: resolveTreeNodePath,
      waitForRender: nextTick,
      expandPath: path => treePanelRef.value?.expandPath?.(path),
      focusDiagram: (id, guard) => treePanelRef.value?.focusNode?.(id, guard),
      isCurrent,
    })
  } finally {
    if (isCurrent()) {
      routeTreeFocusLoading.value = false
      routeTreeFocusError.value = needsTreePath ? lazyTreeSearch.selectionError.value : null
    }
  }
}
const { applyCurrentDiagramNavigation, retryCurrentDiagramTreeFocus } =
  useModelEditorRouteNavigation({
    modelId: routeModelId,
    diagramId: routeDiagramId,
    nodeId: routeNodeId,
    linkId: routeLinkId,
    loadModel: async () => loadModel(),
    applyRouteDiagramSelection,
    applyRouteNodeSelection,
    applyRouteLinkSelection,
    focusRouteDiagramInTree,
    focusRouteNodeInTree,
    afterModelLoad: () => {
      scheduleFetchDocumentsFromApi()
      void whenBackgroundReady().then(() => fetchWikiDocuments())
    },
  })

watch(selectedDiagramId, diagramId => {
  if (selectedDiagramQueryMatches(route.query, diagramId)) return
  void router.replace({ query: withSelectedDiagramQuery(route.query, diagramId) })
})
const showLeaveDialog = ref(false)
const allowLeave = ref(false)
let pendingRoute: RouteLocationRaw | null = null

const confirmLeave = () => {
  showLeaveDialog.value = false
  forgetModelDraft()
  allowLeave.value = true
  if (pendingRoute) {
    const next = pendingRoute
    pendingRoute = null
    void router.push(next)
  }
}
const cancelLeave = () => {
  showLeaveDialog.value = false
  pendingRoute = null
}

onBeforeRouteLeave(to => {
  if (allowLeave.value) {
    allowLeave.value = false
    return true
  }
  if (hasUnsavedChanges.value) {
    showLeaveDialog.value = true
    pendingRoute = to
    return false
  }
  return true
})

const onHistoryShortcutCapture = (event: KeyboardEvent) => {
  if (shouldSkipDeleteHotkey(event)) return
  const isMod = event.ctrlKey || event.metaKey
  if (!isMod) return
  const key = event.code.startsWith('Key')
    ? event.code.slice(3).toLowerCase()
    : event.key.toLowerCase()
  const isUndo = key === 'z' && !event.shiftKey
  const isRedo = key === 'y' || (key === 'z' && event.shiftKey)
  if (!isUndo && !isRedo) return
  diagramHistoryBatcher.flush()
}

const onBeforeUnload = (event: BeforeUnloadEvent) => {
  // An undo can also leave a pending removal with no dirty rows.
  persistModelDraft()
  if (hasUnsavedChanges.value) {
    event.preventDefault()
  }
}

const onPageHide = (): void => {
  // pagehide — более надёжный момент на мобильных (iOS Safari), где beforeunload может не прийти.
  persistModelDraft()
}

onMounted(async () => {
  void loadDiagramTypes()
  await loadModel()
  applyCurrentDiagramNavigation()
  scheduleFetchDocumentsFromApi()
  // Wiki catalog is not needed for the tree/canvas — load after heavy payloads settle.
  void whenBackgroundReady().then(() => fetchWikiDocuments())
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('keydown', onDeleteKeydown)
  window.addEventListener('keydown', onHistoryShortcutCapture, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('keydown', onDeleteKeydown)
  window.removeEventListener('keydown', onHistoryShortcutCapture, true)
  if (documentsFetchTimer) {
    clearTimeout(documentsFetchTimer)
    documentsFetchTimer = null
  }
  documentsFetchSeq += 1
  if (uiErrorTimer) {
    clearTimeout(uiErrorTimer)
    uiErrorTimer = null
  }
  if (diagramCopySuccessTimer) {
    clearTimeout(diagramCopySuccessTimer)
    diagramCopySuccessTimer = null
  }
  // Буфер копирования не должен переживать редактор: типы нод другой модели не совпадают.
  clearNodeClipboard()
})
</script>

<template>
  <MainLayout>
    <template #header>
      <ModelEditorHeader
        :canvas-element="canvasAreaRef"
        :draft-status="draftStatus"
        :live-status="liveLabel"
        :live-state="liveStatus"
        :has-unsaved-changes="hasUnsavedChanges"
        :can-save="!isSaving && !isDiagramReadOnly && !lockLost"
        :toolbar-locked="isSaving"
        :canvas-toggle-buttons="canvasToggleButtons"
        :default-link-type-options="defaultLinkTypeOptions"
        :default-edge-type="defaultEdgeType"
        :can-edit-model="canInspectDiagramJson"
        :show-model-wiki-button="showModelWikiHeaderButton"
        :show-diagram-wiki-button="showDiagramWikiToolbarButton"
        :model-name="model?.name"
        :model-version="model?.version"
        :has-active-diagram="!!activeDiagram && diagramScopeReady"
        :can-undo="canUndo"
        :can-redo="canRedo"
        :can-share="canShareModel"
        :navigation-only-mode="diagramNavigationOnlyMode"
        :diagram-name="activeDiagram?.name ?? ''"
        :diagram-version="activeDiagram?.version ?? ''"
        :diagram-type-badge="activeDiagramTypeBadge"
        :notation-name="activeDiagram ? activeDiagramNotationName : ''"
        :notation-id="activeDiagram?.notationId ?? ''"
        :notation-version="activeDiagram ? activeDiagramNotationVersion : ''"
        :notation-owner-info="activeDiagram ? activeDiagramNotationOwnerLabel : ''"
        :can-open-notation="canOpenActiveDiagramNotation && hasGrant('notation.nav')"
        :newer-notation-version="headerNewerNotationVersion"
        @migrate-notation="openMigrateModal()"
        :diagram-versions="diagramVersionsForCurrentName"
        :selected-diagram-id="selectedDiagramId"
        :is-diagram-read-only="isDiagramReadOnly"
        :layout-busy="layoutBusy"
        :diagram-lock-blocked-by-other="diagramLockBlockedByOther"
        :diagram-lock-holder-display="diagramLockHolderName"
        :diagram-lock-server-newer="diagramLockServerNewerWhileBlocked"
        :diagram-lock-lost="lockLost"
        :diagram-spectators="diagramSpectators"
        :baseline-creating="baselineCreating"
        :baseline-error="baselineError"
        :is-admin="canInspectDiagramJson"
        :show-compare-button="hasGrant('model.compareVersions') && !!model?.id"
        :model-id="model?.id ?? null"
        @action="handleToolbarAction"
        @rename-model="handleRenameModel"
        @share="showShareModal = true"
        @compare="handleOpenCompareModal"
        @open-relation-matrix="handleOpenRelationMatrix"
        @open-validation="handleOpenValidation"
        @open-notation="handleOpenNotationEditor"
        @select-diagram-version="selectedDiagramId = $event"
        @create-baseline="handleCreateBaseline"
        @diagram-lock-reload="handleReloadModelForDiagramLock"
        @diagram-lock-retry="retryAcquire"
        @update:default-edge-type="defaultEdgeType = $event"
      />
    </template>
    <template #default>
      <div
        v-if="catalogLoadWarning"
        class="background-load-warnings"
        role="status"
        aria-live="polite"
      >
        <div v-if="catalogLoadWarning" class="background-load-warnings__item">
          <span>{{ catalogLoadWarning }}</span>
          <button type="button" class="btn btn--secondary" @click="retryCatalogLoad">
            {{ t('common.retry') }}
          </button>
        </div>
      </div>
      <ModelMainPanelLayout ref="workspaceLayoutRef">
        <template #left>
          <ModelTreePalettePanel
            ref="treePanelRef"
            :nodes="treeVisibleNodes"
            :diagrams="state.diagrams"
            :diagram-type-badges="diagramTypeBadges"
            :node-types="state.nodeTypes"
            :tree-root-node-id="treeRootNodeId"
            :root-locked="treeRootLocked"
            :model-sync-managed="modelSyncConfig.autoManaged"
            :views-folder-id="modelSyncConfig.defaultDiagramNodeId"
            :is-admin-user="isAdmin"
            :hidden-node-ids="treeHiddenNodeIds"
            :selected-node-id="selectedNodeId"
            :selected-diagram-id="selectedDiagramId"
            :diagram-locks="diagramLocksForTree"
            :current-user-id="currentUser?.id ?? null"
            :model-name="model?.name"
            :sync-selection-enabled="selectionSyncEnabled"
            :navigation-only-mode="diagramNavigationOnlyMode"
            :can-edit="canInspectDiagramJson"
            :loaded-children-for="loadedChildrenFor"
            :children-pages="childrenPages"
            :children-loading="partialStore.childrenLoading.value"
            :children-errors="partialStore.childrenErrors.value"
            :search-hits="lazyTreeSearch.hits.value"
            :search-query="lazyTreeSearchQuery"
            :search-loading="lazyTreeSearch.loading.value || lazyTreeSearch.selectionLoading.value"
            :search-error="lazyTreeSearch.error.value || lazyTreeSearch.selectionError.value"
            :tree-focus-loading="routeTreeFocusLoading"
            :tree-focus-error="routeTreeFocusError"
            :clipboard-available="!!clipboardNode"
            @select-node="handleTreeSelectNode"
            @search-query-change="lazyTreeSearchQuery = $event"
            @select-search-hit="handleTreeSearchHit"
            @retry-search="
              lazyTreeSearch.selectionError.value
                ? retryTreeSearchSelection()
                : lazyTreeSearch.retry()
            "
            @retry-tree-focus="retryCurrentDiagramTreeFocus"
            @load-children="partialStore.loadChildren"
            @load-next-children-page="partialStore.loadNextChildrenPage"
            @toggle-sync-selection="toggleSelectionSync"
            @open-diagram="handleOpenDiagramFromTree"
            @create-folder="openCreateFolder"
            @create-node="openCreateRegularNode"
            @delete-node="deleteNodeFromTree"
            @create-diagram="openCreateDiagram"
            @delete-diagram="openDiagramDeleteDialog"
            @move-diagram="handleMoveDiagram"
            @move-node="handleMoveNode"
            @rename-node="handleRenameNode"
            @rename-diagram="handleRenameDiagram"
            @copy-diagram-to-model="openDiagramCopyWizard"
            @copy-node="handleCopyNode"
            @paste-node="handlePasteNode"
          />
        </template>

        <div ref="canvasAreaRef" class="model-canvas-area">
          <ModelDiagramCanvas
            v-if="!activeDiagram || diagramScopeReady"
            :key="activeDiagram?.id ?? 'none'"
            ref="diagramCanvasRef"
            :active-diagram="displayDiagram"
            :read-only="isDiagramReadOnly"
            :diagram-dirty="Boolean(activeDiagram?._isDirty)"
            :navigation-only-mode="diagramNavigationOnlyMode"
            :nodes="diagramLockBlockedByOther && liveScene ? liveScene.modelNodes : state.nodes"
            :links="diagramLockBlockedByOther && liveScene ? liveScene.modelLinks : state.links"
            :relations="state.relations"
            :components="state.components"
            :node-types="state.nodeTypes"
            :link-types="state.linkTypes"
            :relation-rules="state.relationRules"
            :grid-visible="gridVisible"
            :mini-map-visible="miniMapVisible"
            :snap-enabled="snapEnabled"
            :align-enabled="alignEnabled"
            :rulers-enabled="rulersEnabled"
            :palette-visible="!isDiagramReadOnly && paletteVisible"
            :palette-allowed-node-type-ids="paletteAllowedNodeTypeIds"
            :auto-link-in-groups="autoLinkInGroups"
            :lock-anchors-enabled="lockAnchorsEnabled"
            :attach-to-outline-enabled="attachToOutlineEnabled"
            :edge-edit-points-enabled="edgeEditPointsEnabled"
            :floating-style-enabled="floatingStyleEnabled"
            :remote-editor-pointer="remoteEditorPointer"
            :live-canvas-epoch="liveCanvasEpoch"
            :comments-visible="commentsSurfaceVisible"
            :comment-counts-by-instance="commentBadgeCounts"
            :comment-unresolved-counts-by-instance="commentBadgeUnresolvedCounts"
            @comment-badge-click="onCommentBadgeClick"
            :integrity-markers="integrityCanvasMarkers"
            :integrity-popover="integrityPopover"
            @integrity-marker-click="
              openIntegrityPopover($event.instanceId, $event.targetType)
            "
            @integrity-repair="applyIntegrityRepair"
            @integrity-popover-close="integrityPopover = null"
            :diagram-live-broadcast-enabled="isDiagramLockHolder"
            :on-remote-pointer-track="onCanvasMouseMoveForPointer"
            :on-remote-pointer-leave="onCanvasMouseLeaveForPointer"
            :selected-model-node-ids="selectedModelNodeIds"
            :selected-model-link-id="selectedModelLinkId"
            :selected-edge-instance-id="selectedEdgeInstanceId"
            :selected-instance-ids="selectedInstanceIds"
            :connection-validator="canConnect"
            @update-diagram="setDiagramAttrs"
            @flush-diagram-history="diagramHistoryBatcher.flush"
            @select-nodes="handleCanvasSelectNodes"
            @select-instance-ids="ids => (selectedInstanceIds = ids)"
            @select-edge-instance-id="id => (selectedEdgeInstanceId = id)"
            @select-link="
              ($event: string | null) => {
                selectedModelLinkId = $event
                selectedModelNodeIds = []
                selectedInstanceIds = []
                selectedEdgeInstanceId = null
                selectedNodeId = null
              }
            "
            @create-node-from-component="createNodeFromPaletteComponent"
            @create-note="createDiagramNote"
            @create-container="createDiagramContainer"
            @add-existing-node="ensureAndAddExistingNode"
            @place-existing-model-link="placeTraceLinkOnDiagram"
            @connect-nodes="startConnectNodes"
            @connect-node-to-edge="connectNodeToEdge"
            @request-auto-link="handleRequestAutoLink"
            @request-boundary-auto-link="handleRequestBoundaryAutoLink"
            @request-boundary-detach="handleRequestBoundaryDetach"
            @request-boundary-rebind="handleRequestBoundaryRebind"
            @reconnect-edge="handleReconnectEdge"
            @reconnect-edge-to-host="reconnectEdgeToHost"
            @find-in-tree="handleFindInTree"
            @node-label-change="handleNodeLabelChange"
            @node-property-change="handleNodePropertyChange"
            @edge-template-props-commit="handleEdgeTemplatePropsCommit"
            @request-delete-node-from-diagram="handleRequestDeleteNodeFromDiagram"
            @request-edit-note="openNoteEditor"
            @request-delete-link="handleRequestDeleteLink"
            @select-canvas-element-id="selectedCanvasElementId = $event"
            @canvas-context-change="handleCanvasContextChange"
            @live-collaboration-gesture="onLiveCollaborationGesture"
            @palette-visible-change="paletteVisible = $event"
            @floating-style-change="handleDiagramElementStyleChange"
            @floating-restore-style="restoreStyleFromNotation"
            @floating-label-change="handleNodeLabelChange"
            @floating-bind-component="handleBindNodeComponent"
            @floating-expand="handleFloatingStyleExpand"
            @open-diagram="selectDiagram"
            @open-document="handleOpenDocumentFromBadge"
          />
          <ModelDiagramScopeStatus
            v-else
            :loading="!diagramScopeError"
            :loading-text="diagramScopeLoadingText"
            :error="diagramScopeError?.message"
            :retry-text="t('common.retry')"
            @retry="retryDiagramScope"
          />
          <div
            v-if="activeDiagram && isActiveNotationRulesLoading"
            class="relation-rules-loading-badge"
            role="status"
            aria-live="polite"
          >
            <UiIcon name="sync" class="relation-rules-loading-badge__icon spin" />
            <span>{{ t('models.relationRulesLoading') }}</span>
          </div>
        </div>

        <template #right>
          <TabPanel v-model="activeRightTab" :tabs="rightPanelTabs">
            <div
              v-if="activeRightTab === 'properties' && selectedNodeLoading"
              class="selection-scope-status"
              role="status"
              aria-live="polite"
            >
              {{ t('models.selectedNodeLoading') }}
            </div>
            <div
              v-else-if="activeRightTab === 'properties' && selectedNodeError"
              class="selection-scope-status selection-scope-status--error"
              role="status"
              aria-live="polite"
            >
              <span>{{ selectedNodeError }}</span>
              <button type="button" class="btn btn--secondary" @click="retrySelectedNode">
                {{ t('common.retry') }}
              </button>
            </div>
            <ModelPropertiesPanel
              v-else-if="activeRightTab === 'properties' && canShowPropertiesTab"
              :active-notation-id="activeNotationId"
              :selected-node="selectedNode"
              :selected-link="selectedLink"
              :node-custom-properties="nodeCustomProperties"
              :node-type-custom-properties="nodeTypeCustomProperties"
              :node-type-scoped-values="nodeTypeScopedValues"
              :link-type-custom-properties="linkTypeCustomProperties"
              :link-type-scoped-values="linkTypeScopedValues"
              :node-binding-component-id="nodeBindingComponentId"
              :link-binding-relation-id="linkBindingRelationId"
              :available-components="availableNodeComponents"
              :available-relations="availableLinkRelations"
              :node-scoped-values="nodeScopedValues"
              :link-scoped-values="linkScopedValues"
              :diagrams="diagramsForProps"
              :model-documents="modelDocuments"
              :wiki-documents="wikiDocumentsList"
              :read-only="isDiagramReadOnly"
              :can-access-wiki="canAccessWiki"
              :can-create-wiki="canCreateWiki"
              @bind-node-component="handleBindNodeComponent"
              @bind-link-relation="
                id => selectedLink && !isDiagramReadOnly && bindLinkRelationFromPanel(id)
              "
              @set-node-type-property-value="
                (k, v) => !isDiagramReadOnly && setNodeTypePropertyValue(k, v)
              "
              @set-link-type-property-value="
                (k, v) => !isDiagramReadOnly && setLinkTypePropertyValue(k, v)
              "
              @set-node-scoped-value="(k, v) => !isDiagramReadOnly && setNodeScopedValue(k, v)"
              @set-link-scoped-value="(k, v) => !isDiagramReadOnly && setLinkScopedValue(k, v)"
              @create-document-for-property="
                (name, scope) =>
                  canCreateWiki && !isDiagramReadOnly && handleCreateDocumentForProperty(name, scope)
              "
              :on-open-node-document="handleOpenNodeDoc"
            />
            <ModelTraceabilityPanel
              v-if="activeRightTab === 'traceability' && canShowTraceabilityTab && selectedNode"
              :model-id="state.modelId"
              :selected-node="selectedNode"
              :nodes="traceabilityNodes"
              :link-types="traceabilityLinkTypes"
              :authoritative-revision="partialStore.materializedRevision.value"
              :diagram-revision="traceabilityDiagramRevision"
              :active-diagram="activeDiagram"
              :active-notation-id="activeNotationId"
              :is-diagram-read-only="isDiagramReadOnly"
              :relations="state.relations"
              :can-connect="canConnect"
              :can-drag-node-to-diagram="canDragTraceabilityNodeToDiagram"
              :is-diagram-only-edge-model-link-id="isDiagramOnlyEdgeModelLinkId"
              :begin-request="beginTraceabilityRequest"
              :is-request-current="isTraceabilityRequestCurrent"
              :merge-partial-entities="mergeTraceabilityEntities"
              :resolve-branch-rows="resolveTraceabilityRows"
              :resolve-diagram-references="resolveTraceabilityDiagramReferences"
              @open-diagram="selectDiagram"
              @focus-node="handleTraceabilityFocusNode"
              @add-node-to-diagram="handleTraceabilityAddNodeToDiagram"
            />
            <CommentsPanel
              v-if="activeRightTab === 'comments' && activeDiagram && hasGrant('model.comments')"
              ref="commentsPanelRef"
              :diagram-id="activeDiagram.id"
              :can-edit="canInspectDiagramJson"
              :current-user-id="currentUser?.id ?? null"
              :selected-instance="commentSelection"
              :is-active="activeRightTab === 'comments'"
              :focus-thread-id="commentFocusThreadId"
              @focus-instance="focusCommentInstance"
              @threads-changed="refreshCommentBadgeCounts"
            />
            <NodeStylePanel
              v-if="activeRightTab === 'style' && canShowStyleTab"
              :selected-element-id="selectedCanvasElementId"
              :interaction-manager="diagramInteractionManager"
              :renderer="diagramRenderer"
              :current-diagram-style="selectedElementDiagramStyle"
              :can-restore-style="hasDiagramStyleOverride"
              @style-change="handleDiagramElementStyleChange"
              @restore-style="restoreStyleFromNotation"
            />
            <CompositeStylePanel
              v-if="activeRightTab === 'composite-style' && canShowStyleTab"
              :current-diagram-style="selectedElementDiagramStyle"
              :component-properties="nodeCustomProperties"
              :node-type-properties="nodeTypeCustomProperties"
              :can-restore-style="hasDiagramStyleOverride"
              @style-change="handleDiagramElementStyleChange"
              @restore-style="restoreStyleFromNotation"
            />
          </TabPanel>
        </template>
      </ModelMainPanelLayout>
    </template>
  </MainLayout>

  <SaveToast
    :saving="isSaving"
    :success="saveSuccess || diagramCopySuccess"
    :success-message="diagramCopySuccess ? t('models.diagramCopy.success') : null"
    :error="saveError || uiError"
    :progress="saveProgress"
  />
  <RemoteCascadeConflictNotice
    v-if="remoteCascadeConflictCount > 0"
    :count="remoteCascadeConflictCount"
    @discard="discardRemoteCascadeConflictLinks"
    @reload="reloadAfterRemoteCascadeConflict"
  />
  <GranularSyncErrorNotice
    v-if="firstGranularSyncFailure"
    :entity="firstGranularSyncFailure.entity"
    :message="firstGranularSyncFailure.message"
    @retry="firstGranularSyncFailure.retry"
  />
  <GranularSyncErrorNotice
    v-if="showImportWizard && oefDetachedSnapshot.stale.value"
    entity="links"
    :message="t('models.oefDetachedLinksStale')"
    @retry="oefDetachedSnapshot.load"
  />

  <DiagramCopyWizard
    :open="showDiagramCopyWizard"
    :source-model-id="model?.id ?? ''"
    :source-diagram-id="sourceDiagramIdForCopy"
    :source-notation-id="
      state.diagrams.find(d => d.id === sourceDiagramIdForCopy)?.notationId ?? null
    "
    @close="showDiagramCopyWizard = false"
    @committed="handleDiagramCopyCommitted"
  />

  <BatchSaveConflictModal
    v-if="batchSaveConflict && batchSaveConflict.length > 0"
    :conflict-count="batchSaveConflict.length"
    :rows="batchSaveConflictRows"
    :cross-link-warnings="batchConflictCrossLinkWarningRows"
    @close="dismissBatchSaveConflict"
    @reload="handleBatchConflictReload"
    @overwrite="handleBatchConflictOverwrite"
    @dismiss="dismissBatchSaveConflict"
  />

  <DiagramTrashConflictModal
    v-if="diagramNameVersionConflict?.error === 'DIAGRAM_NAME_VERSION_IN_TRASH'"
    :name="diagramNameVersionConflict.name"
    :version="diagramNameVersionConflict.version"
    :suggested-version="diagramNameVersionConflict.suggestedVersion"
    @close="dismissDiagramNameVersionConflict"
    @bump="resolveDiagramTrashBump"
    @replace="resolveDiagramTrashReplace"
  />

  <SaveAuditModal
    v-if="saveAuditOpen"
    :issues="saveAuditIssues"
    :node-names="saveAuditNodeNames"
    :blocked="saveAuditBlocked"
    @close="handleSaveAuditClose"
    @apply-fix="handleSaveAuditApplyFix"
    @save="handleSaveAuditSave"
    @find-in-tree="handleSaveAuditFindInTree"
  />

  <LayoutPreviewModal
    v-if="layoutPreviewBefore"
    :open="showLayoutPreviewModal"
    :before="layoutPreviewBefore"
    :busy="layoutBusy"
    @close="handleLayoutPreviewClose"
    @apply="handleLayoutPreviewApply"
    @error="msg => setUiError(msg || t('toolbar.autoLayoutFailed'))"
  />

  <CreateNodeModal
    v-if="showCreateNodeModal"
    :title="createNodeModalTitle"
    :kind="createNodeModal.kind"
    :name="newNodeName"
    :node-type-id="newNodeTypeId"
    :node-type-options="
      nonDirectoryNodeTypes.map(typeItem => ({ id: typeItem.id, label: typeItem.name }))
    "
    :can-create="canCreateNodeFromModal"
    :pending="createNodePending"
    @close="closeCreateNodeModal"
    @create="createNode"
    @update:name="newNodeName = $event"
    @update:node-type-id="newNodeTypeId = $event"
  />

  <MigrateNotationModal
    v-if="showMigrateModal && migrateTarget"
    :target-name="migrateTarget.name"
    :target-version="migrateTarget.version"
    :unmapped-components="migratePreviewUnmapped.components"
    :unmapped-relations="migratePreviewUnmapped.relations"
    :migrating="isMigrating"
    @close="closeMigrateModal"
    @confirm="confirmMigrateNotation"
  />

  <NoteEditorModal
    v-if="showNoteEditorModal"
    :text="noteEditorText"
    @close="cancelNoteEditor"
    @save="saveNoteEditor"
    @update:text="noteEditorText = $event"
  />

  <CreateDiagramModal
    v-if="showCreateDiagramModal"
    :name="newDiagramName"
    :version="newDiagramVersion"
    :notation-id="newDiagramNotationId"
    :notation-options="
      state.notations.map(notation => ({
        id: notation.id,
        label: `${notation.name} (${notation.version})`,
      }))
    "
    :has-name-version-conflict="hasDiagramNameVersionConflict"
    :trash-conflict="diagramTrashConflict"
    :pending="createDiagramPending"
    @close="showCreateDiagramModal = false"
    @create="createDiagram"
    @bump-version="createDiagramWithBumpedVersion"
    @replace-deleted="createDiagramReplacingDeleted"
    @update:name="newDiagramName = $event"
    @update:version="newDiagramVersion = $event"
    @update:notation-id="newDiagramNotationId = $event"
  />

  <ChoiceListModal
    v-if="showComponentChoiceModal"
    :title="t('diagram.selectComponent')"
    :options="componentChoiceOptions"
    @close="handleComponentChoiceModalClose"
    @select="finalizeComponentChoiceForDiagram"
  />

  <ChoiceListModal
    v-if="showRelationChoiceModal"
    :title="t('diagram.selectRelation')"
    :options="relationChoiceOptions"
    @close="showRelationChoiceModal = false"
    @select="finalizeConnection"
  />

  <LinkReuseModal
    v-if="showReuseLinkModal"
    :options="reuseLinkModalOptions"
    @close="showReuseLinkModal = false"
    @select="handleSelectExistingLink"
    @create-new="handleCreateNewLinkFromReuseModal"
  />

  <UnsavedChangesModal
    v-if="showDiagramSwitchModal"
    variant="save-or-discard"
    :title="t('models.unsavedChangesTitle')"
    :message="
      pendingDiagramAction === 'close'
        ? t('models.saveBeforeCloseDiagram')
        : t('models.saveBeforeSwitchDiagram')
    "
    :stay-label="t('common.cancel')"
    :confirm-label="t('models.dontSave')"
    :save-label="
      pendingDiagramAction === 'close' ? t('models.saveAndClose') : t('models.saveAndSwitch')
    "
    max-width="500px"
    :confirm-disabled="isLoading || isSaving"
    :save-disabled="isSaving"
    @stay="cancelDiagramSwitch"
    @confirm="switchDiagramWithoutSave"
    @save="saveAndSwitchDiagram"
    @close="cancelDiagramSwitch"
  />

  <ConfirmModal
    v-if="showNodeDeleteModal"
    :title="t('models.deleteNodeTitle')"
    :message="nodeDeleteConfirmMessage"
    danger
    @close="cancelNodeDelete"
    @confirm="confirmNodeDelete"
  >
    <template #warning>
      <div v-if="nodeDeleteWarning" class="node-delete-warning" role="alert">
        {{ nodeDeleteWarning }}
      </div>
    </template>
  </ConfirmModal>

  <ConfirmModal
    v-if="showDiagramDeleteModal"
    :title="t('models.deleteDiagramTitle')"
    :message="
      t('models.deleteDiagramConfirm', { name: pendingDeleteDiagramName || t('common.unnamed') })
    "
    danger
    @close="cancelDiagramDelete"
    @confirm="confirmDiagramDelete"
  />

  <LinkDeleteModal
    v-if="showLinkDeleteModal"
    :allow-remove-from-model="allowRemoveLinkFromModel"
    @close="cancelLinkDelete"
    @remove-from-diagram="removeLinkFromCurrentDiagram"
    @remove-from-model="removeLinkFromModel"
  />

  <ConfirmModal
    v-if="showLeaveDialog"
    :title="t('models.unsavedChangesTitle')"
    :message="t('models.leaveUnsavedText')"
    :cancel-label="t('models.stay')"
    :confirm-label="t('models.leave')"
    danger
    max-width="400px"
    @close="cancelLeave"
    @confirm="confirmLeave"
  />

  <ModelDraftRestoreModal
    v-if="showDraftPrompt && pendingModelDraft"
    :model-name="model?.name || pendingModelDraft.model.name"
    :saved-at="pendingModelDraft.savedAt"
    :changes="pendingDraftChanges"
    @close="dismissDraftPrompt"
    @restore="restoreDraftChange"
    @discard="discardDraftChange"
  />

  <DiagramJsonModal
    v-if="showDiagramJson"
    :content="diagramJsonContent"
    @close="showDiagramJson = false"
    @copy="copyDiagramJson"
  />

  <ShareAccessModal
    v-if="showShareModal && model"
    :title="t('models.accessTitle')"
    resource-type="MODEL"
    :resource-id="model.id"
    @close="showShareModal = false"
  />

  <ValidationScriptsRunModal
    v-if="showValidationScriptsModal && validationRunPayload"
    :snapshot="validationRunPayload.snapshot"
    :open-diagram-id="validationRunPayload.openDiagramId"
    :query="handleDiagramScriptQuery"
    :can-edit="canInspectDiagramJson"
    @close="closeValidationScriptsModal"
    @select-issue="handleValidationIssueSelect"
    @apply-commands="handleApplyDiagramScriptCommands"
  />

  <DiagramImageShareModal
    v-if="showDiagramImageShareModal"
    :visible="true"
    :diagram-id="activeDiagram?.id ?? null"
    :diagram-name="activeDiagram?.name ?? ''"
    :model-id="model?.id ?? null"
    :on-upload-preview="uploadDiagramPreview"
    @close="showDiagramImageShareModal = false"
  />

  <ModelImportWizard
    v-if="showImportWizard"
    :visible="showImportWizard"
    :model-id="state.modelId ?? ''"
    :notations="state.notations"
    :node-types="state.nodeTypes"
    :link-types="state.linkTypes"
    :components="state.components"
    :relations="state.relations"
    :relation-rules="state.relationRules"
    :existing-nodes="state.nodes"
    :existing-links="detachedConsumerLinks"
    :existing-diagrams="state.diagrams"
    :import-busy="isImportingOef"
    :import-progress="oefImportProgress"
    :ensure-notation-catalog="ensureImportNotationCatalog"
    :ensure-diagram-attrs="ensureImportDiagramAttrs"
    @close="showImportWizard = false"
    @submit="handleOefImportSubmit"
  />

  <OefImportReportModal
    v-if="oefImportReport"
    :report="oefImportReport"
    :warning-label="oefWarningLabel"
    @close="oefImportReport = null"
  />

  <DocumentEditorModal
    v-if="showDocModal"
    :title="docModalTitle"
    :file-id="docModalFileId"
    :read-only="
      !canInspectDiagramJson || (!docModalFileId && !hasGrant('model.wiki.create'))
    "
    @saved="handleDocSaved"
    @close="handleDocModalClose"
  />

  <ModelVersionDiffModal
    v-if="showCompareModal && model"
    :model-id="model.id"
    :model-version="model.version"
    :related-versions="compareModalState.relatedVersions"
    :related-versions-loading="compareModalState.relatedVersionsLoading"
    :compare-target-id="compareModalState.compareTargetId"
    :compare-target-loading="compareModalState.compareTargetLoading"
    :compare-target-error="compareModalState.compareTargetError"
    :diff="compareModalState.diff"
    @close="handleCompareModalClose"
    @select-version="versionDiff.loadCompareTarget"
  />

  <ModelEditorLoadProgress
    v-if="loadProgress && !initialSnapshotReady && !errorMessage"
    :progress="loadProgress"
  />
  <div v-if="errorMessage" class="overlay-loading overlay-loading--error">
    <UiIcon name="error" class="overlay-loading__icon" />
    <span>{{ errorMessage }}</span>
  </div>
</template>

<style scoped>
.node-delete-warning {
  margin-top: 12px;
  padding: 10px 14px;
  color: var(--base-text);
  font-size: 13px;
  line-height: 1.5;
  background: color-mix(in srgb, var(--warning) 10%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--warning) 45%, var(--surface));
  border-left: 4px solid var(--warning);
  border-radius: 8px;
}

.selection-scope-status {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  color: var(--text-muted);
  font-size: 13px;
}

.selection-scope-status--error {
  color: var(--danger);
}

.overlay-loading {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: color-mix(in srgb, var(--base-bg) 84%, transparent);
  color: var(--text-muted);
  z-index: 2000;
  font-size: 14px;
  font-weight: 500;
}

.overlay-loading--soft {
  background: color-mix(in srgb, var(--base-bg) 72%, transparent);
}

.overlay-loading--error {
  color: var(--danger);
}

.overlay-loading__icon {
  width: 24px;
  height: 24px;
}

.background-load-warnings {
  display: grid;
  gap: 6px;
  padding: 8px 12px;
  color: var(--warning);
  background: color-mix(in srgb, var(--warning) 8%, var(--surface));
  border-bottom: 1px solid color-mix(in srgb, var(--warning) 35%, var(--border));
}

.background-load-warnings__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}







.model-canvas-area {
  position: relative;
  height: 100%;
  min-height: 0;
}

.relation-rules-loading-badge {
  position: absolute;
  right: 12px;
  top: 56px;
  z-index: 14;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--primary) 28%, var(--border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 90%, var(--primary-soft));
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 500;
}

.relation-rules-loading-badge__icon {
  width: 16px;
  height: 16px;
  color: var(--primary);
}


</style>
