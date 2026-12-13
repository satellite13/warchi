import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import { apiGet } from '@/composables/useApi'
import { useAuth } from '@/composables/useAuth'
import { useFeatureGrants } from '@/composables/useFeatureGrants'
import { bumpMinor, compareVersions } from '@/utils/version'
import { createId, parseNodeAttrs } from '../modelAttrs'
import type { EditorNode, ModelEditorState, TreeParentScope } from '../types'
import { applyDefaultsToEditorNode } from '../utils/syncDefaultsOnLoad'
import { parseTypeAttrs } from '@/domain/attrs/notationAttrs'
import { type DiagramNameVersionConflict } from './useModelBatchSave'
import {
  isTreeFolderAlive,
  rowEditSeq,
  type ModelTreeHistory,
} from './useModelTreeHistory'

type TranslateFn = (key: string, params?: Record<string, unknown>) => string

export function useModelTreeOperations(options: {
  state: Ref<ModelEditorState>
  model: Ref<{ attrs?: string | null } | null>
  selectedDiagramId: Ref<string | null>
  t: TranslateFn
  setUiError: (message: string) => void
  clearUiError: () => void
  markNodeDirty: (nodeId: string) => void
  markDiagramDirty: (diagramId: string) => void
  ensureDiagramAttrsLoaded?: (diagramId: string) => void
  isChildrenScopeComplete?: (scope: TreeParentScope) => boolean
  ensureChildrenScopeComplete?: (scope: TreeParentScope) => Promise<void>
  reconcileMaterializedRows?: (affectedScopes?: readonly TreeParentScope[] | 'all') => void
  /** Resource ACL EDIT/OWNER/ADMIN */
  canEdit?: Ref<boolean> | ComputedRef<boolean>
  treeHistory?: ModelTreeHistory
}) {
  const { hasGrant } = useFeatureGrants()
  const { currentUser, isAdmin } = useAuth()
  const canEditModel = () => options.canEdit?.value !== false

  const createNodeModal = ref<{ parentNodeId: string | null; kind: 'folder' | 'node' }>({
    parentNodeId: null,
    kind: 'node',
  })
  const showCreateNodeModal = ref(false)
  const createNodePending = ref(false)
  const newNodeName = ref('')
  const newNodeTypeId = ref('')

  const showCreateDiagramModal = ref(false)
  const createDiagramNodeId = ref<string | null>(null)
  const newDiagramName = ref('')
  const newDiagramVersion = ref('1.0.0')
  const newDiagramNotationId = ref('')
  const diagramTrashConflict = ref<DiagramNameVersionConflict | null>(null)
  const createDiagramPending = ref(false)

  const normalizedNewDiagramName = computed(() => newDiagramName.value.trim().toLowerCase())
  const normalizedNewDiagramVersion = computed(() => (newDiagramVersion.value || '1.0.0').trim())
  const hasDiagramNameVersionConflict = computed(() => {
    if (!normalizedNewDiagramName.value || !normalizedNewDiagramVersion.value) return false
    return options.state.value.diagrams.some(diagram => {
      if (diagram._isDeleted) return false
      return (
        diagram.name.trim().toLowerCase() === normalizedNewDiagramName.value &&
        diagram.version.trim() === normalizedNewDiagramVersion.value
      )
    })
  })

  watch([normalizedNewDiagramName, () => newDiagramNotationId.value], () => {
    const name = normalizedNewDiagramName.value
    const notationId = newDiagramNotationId.value
    if (!name || !notationId) return
    const matching = options.state.value.diagrams.filter(
      d => !d._isDeleted && d.name.trim().toLowerCase() === name && d.notationId === notationId
    )
    if (matching.length === 0) return
    const maxVersion = matching.reduce(
      (max, d) => (compareVersions(d.version, max) > 0 ? d.version : max),
      matching[0]!.version
    )
    const bumped = bumpMinor(maxVersion)
    if (bumped) newDiagramVersion.value = bumped
  })

  const directoryNodeType = computed(
    () =>
      options.state.value.nodeTypes.find(
        typeItem => typeItem.name.trim().toLowerCase() === 'directory'
      ) ?? null
  )
  const nonDirectoryNodeTypes = computed(() =>
    options.state.value.nodeTypes.filter(
      typeItem => typeItem.name.trim().toLowerCase() !== 'directory'
    )
  )
  const nodeTypeDefaultDirectoryById = computed(() => {
    const map = new Map<string, string>()
    for (const nodeType of options.state.value.nodeTypes) {
      const defaultDirectoryPath = parseTypeAttrs(
        nodeType.attrs ?? null
      ).defaultDirectoryPath?.trim()
      if (defaultDirectoryPath) {
        map.set(nodeType.id, defaultDirectoryPath)
      }
    }
    return map
  })
  const createNodeModalTitle = computed(() =>
    createNodeModal.value.kind === 'folder'
      ? options.t('models.createFolderTitle')
      : options.t('models.createNodeTitle')
  )
  const nodeTypeSearchQuery = ref('')
  const nodeTypeDropdownOpen = ref(false)
  const filteredNodeTypes = computed(() => {
    const query = nodeTypeSearchQuery.value.trim().toLowerCase()
    if (!query) return nonDirectoryNodeTypes.value
    return nonDirectoryNodeTypes.value.filter(t => t.name.toLowerCase().includes(query))
  })
  const selectedNodeTypeName = computed(() => {
    if (!newNodeTypeId.value) return ''
    return nonDirectoryNodeTypes.value.find(t => t.id === newNodeTypeId.value)?.name ?? ''
  })

  const treeRootNodeId = computed<string | null>(() => {
    const raw = options.model.value?.attrs
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const rootId = parsed.treeRootNodeId
      return typeof rootId === 'string' && rootId.trim().length > 0 ? rootId : null
    } catch {
      return null
    }
  })

  /**
   * Скоуп sync-флагов модели (`attrs.sync`, пишет org-tree-sync; меняют MCP/админ):
   * `autoManaged` — модель управляется синхронизацией, `defaultDiagramNodeId` —
   * Views-ветка (место по умолчанию для новых диаграмм и единственная зона их переносов).
   */
  const modelSyncConfig = computed<{ autoManaged: boolean; defaultDiagramNodeId: string | null }>(
    () => {
      const raw = options.model.value?.attrs
      if (!raw) return { autoManaged: false, defaultDiagramNodeId: null }
      try {
        const sync = (JSON.parse(raw) as Record<string, unknown>).sync
        if (!sync || typeof sync !== 'object' || Array.isArray(sync)) {
          return { autoManaged: false, defaultDiagramNodeId: null }
        }
        const record = sync as Record<string, unknown>
        const viewsId =
          typeof record.defaultDiagramNodeId === 'string' && record.defaultDiagramNodeId.trim()
            ? record.defaultDiagramNodeId
            : null
        return { autoManaged: record.autoManaged === true, defaultDiagramNodeId: viewsId }
      } catch {
        return { autoManaged: false, defaultDiagramNodeId: null }
      }
    }
  )

  const resolveTreeParentId = (parentNodeId: string | null): string | null =>
    parentNodeId ?? treeRootNodeId.value ?? null

  const treeScopeForParent = (parentNodeId: string | null): TreeParentScope =>
    parentNodeId == null || parentNodeId === treeRootNodeId.value
      ? { kind: 'root' }
      : { kind: 'node', nodeId: parentNodeId }

  const isSiblingScopeComplete = (parentNodeId: string | null): boolean => {
    const parent = parentNodeId
      ? options.state.value.nodes.find(node => node.id === parentNodeId && !node._isDeleted)
      : null
    if (parent?._isNew || parent?.hasChildren === false) return true
    return options.isChildrenScopeComplete?.(treeScopeForParent(parentNodeId)) ?? true
  }

  const ensureCompleteSiblingScope = async (parentNodeId: string | null): Promise<boolean> => {
    if (isSiblingScopeComplete(parentNodeId)) return true
    try {
      await options.ensureChildrenScopeComplete?.(treeScopeForParent(parentNodeId))
    } catch {
      // The shared mutation error below intentionally hides transport details.
    }
    if (isSiblingScopeComplete(parentNodeId)) return true
    options.setUiError(options.t('models.treeScopeIncompleteMutation'))
    return false
  }

  const syncParentHasChildren = (parentNodeId: string | null): void => {
    if (!parentNodeId) return
    const parent = options.state.value.nodes.find(
      node => node.id === parentNodeId && !node._isDeleted
    )
    if (parent) {
      parent.hasChildren = options.state.value.nodes.some(
        node => !node._isDeleted && node.parentNodeId === parentNodeId
      )
    }
  }

  const canCreateNodeFromModal = computed(() => {
    if (!newNodeName.value.trim()) return false
    if (createNodeModal.value.kind === 'folder') return !!directoryNodeType.value
    return !!newNodeTypeId.value
  })

  const getNextTreeOrderForParent = (parentNodeId: string | null): number => {
    const siblingOrders = options.state.value.nodes
      .filter(node => !node._isDeleted && node.parentNodeId === parentNodeId)
      .map(node => node.parsedAttrs.treeOrder ?? 0)
    if (siblingOrders.length === 0) return 0
    return Math.max(...siblingOrders) + 1
  }

  /**
   * Фабрика локальной (_isNew) ноды дерева для модального создания —
   * обёртка над модульной createLocalNode с state композабла.
   */
  const createLocalNode = (input: {
    id: string
    name: string
    nodeTypeId: string
    parentNodeId: string | null
    treeOrder: number
  }): EditorNode => createLocalNodeFor(options.state, input)

  const normalizeDirectoryPathSegments = (rawPath: string): string[] =>
    rawPath
      .split(/[\\/]+/)
      .map(segment => segment.trim())
      .filter(segment => segment.length > 0)

  const ensureDirectoryPath = async (
    rawPath: string
  ): Promise<{ parentNodeId: string | null; createdDirectoryIds: string[] }> => {
    const directoryTypeId = directoryNodeType.value?.id
    if (!directoryTypeId) return { parentNodeId: null, createdDirectoryIds: [] }

    const segments = normalizeDirectoryPathSegments(rawPath)
    if (segments.length === 0)
      return { parentNodeId: resolveTreeParentId(null), createdDirectoryIds: [] }

    let currentParentNodeId = resolveTreeParentId(null)
    const createdDirectoryIds: string[] = []

    for (const segment of segments) {
      if (!(await ensureCompleteSiblingScope(currentParentNodeId))) {
        return { parentNodeId: null, createdDirectoryIds: [] }
      }
      const normalizedSegment = segment.toLowerCase()
      const existingDirectory = options.state.value.nodes.find(node => {
        if (node._isDeleted) return false
        if (node.nodeTypeId !== directoryTypeId) return false
        if ((node.parentNodeId ?? null) !== (currentParentNodeId ?? null)) return false
        return node.name.trim().toLowerCase() === normalizedSegment
      })

      if (existingDirectory) {
        currentParentNodeId = existingDirectory.id
        continue
      }

      const createdDirectoryId = createId()
      const treeOrder = getNextTreeOrderForParent(currentParentNodeId)
      options.state.value.nodes.push(
        createLocalNode({
          id: createdDirectoryId,
          name: segment,
          nodeTypeId: directoryTypeId,
          parentNodeId: currentParentNodeId,
          treeOrder,
        })
      )
      syncParentHasChildren(currentParentNodeId)
      options.reconcileMaterializedRows?.([treeScopeForParent(currentParentNodeId)])
      createdDirectoryIds.push(createdDirectoryId)
      currentParentNodeId = createdDirectoryId
    }

    if (!(await ensureCompleteSiblingScope(currentParentNodeId))) {
      return { parentNodeId: null, createdDirectoryIds: [] }
    }
    return { parentNodeId: currentParentNodeId, createdDirectoryIds }
  }

  const reindexTreeOrders = (parentNodeId: string | null): void => {
    let nextOrder = 0
    for (const node of options.state.value.nodes) {
      if (node._isDeleted || (node.parentNodeId ?? null) !== parentNodeId) continue
      if (node.parsedAttrs.treeOrder !== nextOrder) {
        node.parsedAttrs.treeOrder = nextOrder
        options.markNodeDirty(node.id)
      }
      nextOrder += 1
    }
  }

  const openCreateFolder = (parentNodeId: string | null) => {
    if (!canEditModel()) return
    if (parentNodeId == null) {
      if (!hasGrant('model.tree.createRoot')) return
    } else if (!hasGrant('model.tree.createChildFolder')) {
      return
    }
    if (!directoryNodeType.value) {
      options.setUiError(options.t('models.directoryTypeNotFound'))
      return
    }
    if (isSyncManagedRootParent(parentNodeId)) {
      options.setUiError(options.t('models.syncRootForbidden'))
      return
    }
    if (isNodeLocked(parentNodeId) && !isNodeInsideViewsBranch(parentNodeId)) {
      options.setUiError(options.t('models.folderLocked'))
      return
    }
    const resolvedParentNodeId = resolveTreeParentId(parentNodeId)
    createNodeModal.value = { parentNodeId: resolvedParentNodeId, kind: 'folder' }
    newNodeName.value = ''
    newNodeTypeId.value = directoryNodeType.value.id
    options.clearUiError()
    showCreateNodeModal.value = true
  }

  const openCreateRegularNode = (parentNodeId: string | null) => {
    if (!canEditModel()) return
    if (parentNodeId == null && !hasGrant('model.tree.createRootNode')) return
    if (parentNodeId != null && !hasGrant('model.tree.createNode')) return
    if (isSyncManagedRootParent(parentNodeId)) {
      options.setUiError(options.t('models.syncRootForbidden'))
      return
    }
    if (modelSyncConfig.value.autoManaged) {
      options.setUiError(options.t('models.syncNodesForbidden'))
      return
    }
    if (isNodeLocked(parentNodeId)) {
      options.setUiError(options.t('models.folderLocked'))
      return
    }
    if (nonDirectoryNodeTypes.value.length === 0) {
      options.setUiError(options.t('models.noAvailableNodeTypes'))
      return
    }
    const resolvedParentNodeId = resolveTreeParentId(parentNodeId)
    createNodeModal.value = { parentNodeId: resolvedParentNodeId, kind: 'node' }
    newNodeName.value = ''
    newNodeTypeId.value = nonDirectoryNodeTypes.value[0]?.id ?? ''
    nodeTypeSearchQuery.value = ''
    nodeTypeDropdownOpen.value = false
    options.clearUiError()
    showCreateNodeModal.value = true
  }

  const createNode = async (): Promise<void> => {
    if (createNodePending.value || !newNodeName.value.trim()) return
    const nodeTypeId =
      createNodeModal.value.kind === 'folder'
        ? (directoryNodeType.value?.id ?? '')
        : newNodeTypeId.value
    if (!nodeTypeId) return
    createNodePending.value = true
    const nodeName = newNodeName.value.trim()
    const parentNodeId = createNodeModal.value.parentNodeId ?? null
    try {
      if (!(await ensureCompleteSiblingScope(parentNodeId))) return
      const treeOrder = getNextTreeOrderForParent(parentNodeId)
      options.state.value.nodes.push(
        createLocalNode({
          id: createId(),
          name: nodeName,
          nodeTypeId,
          parentNodeId,
          treeOrder,
        })
      )
      syncParentHasChildren(parentNodeId)
      options.reconcileMaterializedRows?.([treeScopeForParent(parentNodeId)])
      showCreateNodeModal.value = false
    } finally {
      createNodePending.value = false
    }
  }

  const openCreateDiagram = (nodeId: string | null) => {
    if (!canEditModel()) return
    if (!hasGrant('model.diagram.create')) return
    if (isNodeNoDiagrams(nodeId)) {
      options.setUiError(options.t('models.folderNoDiagrams'))
      return
    }
    const targetNodeId =
      nodeId ?? modelSyncConfig.value.defaultDiagramNodeId ?? treeRootNodeId.value ?? null
    if (modelSyncConfig.value.autoManaged) {
      // В sync-моделях диаграммы создаются только в Views-ветке (defaultDiagramNodeId);
      // без явной папки цель по умолчанию — Views.
      if (nodeId != null && !isNodeInsideViewsBranch(nodeId)) {
        options.setUiError(options.t('models.diagramViewsOnly'))
        return
      }
    }
    if (nodeId == null && !hasGrant('model.tree.createRoot')) return
    createDiagramNodeId.value = targetNodeId
    newDiagramName.value = ''
    newDiagramVersion.value = '1.0.0'
    newDiagramNotationId.value = options.state.value.notations[0]?.id ?? ''
    diagramTrashConflict.value = null
    options.clearUiError()
    showCreateDiagramModal.value = true
  }

  const findLocalTrashConflict = (): DiagramNameVersionConflict | null => {
    const name = normalizedNewDiagramName.value
    const version = normalizedNewDiagramVersion.value
    const deleted = options.state.value.diagrams.find(
      diagram =>
        diagram._isDeleted === true &&
        diagram._isNew !== true &&
        diagram.name.trim().toLowerCase() === name &&
        diagram.version.trim() === version
    )
    if (!deleted) return null
    return {
      error: 'DIAGRAM_NAME_VERSION_IN_TRASH',
      name: deleted.name,
      version: deleted.version,
      deletedDiagramId: deleted.id,
      suggestedVersion: bumpMinor(deleted.version),
    }
  }

  const pushNewDiagram = (replaceDeletedId?: string): void => {
    const id = createId()
    options.state.value.diagrams.push({
      id,
      name: newDiagramName.value.trim(),
      version: newDiagramVersion.value || '1.0.0',
      ownerId: options.state.value.ownerId,
      modelId: options.state.value.modelId,
      nodeId: createDiagramNodeId.value ?? treeRootNodeId.value ?? null,
      notationId: newDiagramNotationId.value,
      createdAt: null,
      updatedAt: null,
      parsedAttrs: { instances: { nodes: [], edges: [] } },
      _isNew: true,
      ...(replaceDeletedId ? { _replaceDeletedId: replaceDeletedId } : {}),
    })
    options.selectedDiagramId.value = id
    diagramTrashConflict.value = null
    showCreateDiagramModal.value = false
  }

  const createDiagram = async (): Promise<void> => {
    if (!newDiagramName.value.trim() || !newDiagramNotationId.value) return
    if (hasDiagramNameVersionConflict.value) {
      options.setUiError(options.t('models.diagramConflictMessage'))
      return
    }
    options.clearUiError()
    const localTrash = findLocalTrashConflict()
    if (localTrash) {
      diagramTrashConflict.value = localTrash
      return
    }
    createDiagramPending.value = true
    try {
      const modelId = options.state.value.modelId
      const params = new URLSearchParams({
        modelId,
        name: newDiagramName.value.trim(),
        version: newDiagramVersion.value || '1.0.0',
      })
      const result = await apiGet<DiagramNameVersionConflict & { status?: string }>(
        `/diagrams/name-version-availability?${params.toString()}`
      )
      if (result?.success) {
        const status = result.data.status ?? result.data.error
        if (status === 'DIAGRAM_NAME_VERSION_EXISTS') {
          options.setUiError(options.t('models.diagramConflictMessage'))
          return
        }
        if (status === 'DIAGRAM_NAME_VERSION_IN_TRASH' && result.data.deletedDiagramId) {
          diagramTrashConflict.value = {
            error: 'DIAGRAM_NAME_VERSION_IN_TRASH',
            name: result.data.name,
            version: result.data.version,
            deletedDiagramId: result.data.deletedDiagramId,
            suggestedVersion: result.data.suggestedVersion,
          }
          return
        }
      }
      pushNewDiagram()
    } finally {
      createDiagramPending.value = false
    }
  }

  const createDiagramWithBumpedVersion = (): void => {
    const suggested = diagramTrashConflict.value?.suggestedVersion
    if (!suggested) return
    newDiagramVersion.value = suggested
    diagramTrashConflict.value = null
    pushNewDiagram()
  }

  const createDiagramReplacingDeleted = (): void => {
    const deletedId = diagramTrashConflict.value?.deletedDiagramId
    if (!deletedId) return
    pushNewDiagram(deletedId)
  }

  watch([normalizedNewDiagramName, normalizedNewDiagramVersion], () => {
    diagramTrashConflict.value = null
  })

  const isDirectoryNode = (nodeId: string): boolean => {
    const node = options.state.value.nodes.find(item => item.id === nodeId)
    if (!node) return false
    const nodeType = options.state.value.nodeTypes.find(type => type.id === node.nodeTypeId)
    return (nodeType?.name ?? '').trim().toLowerCase() === 'directory'
  }

  /** Флаги защищённой папки (typeProperties Directory-узла; значения — MCP/админ). */
  const isNodeLocked = (nodeId: string | null | undefined): boolean =>
    !!nodeId &&
    options.state.value.nodes.find(item => item.id === nodeId)?.parsedAttrs.typeProperties
      ?.locked === true

  const isNodeNoDiagrams = (nodeId: string | null | undefined): boolean =>
    !!nodeId &&
    options.state.value.nodes.find(item => item.id === nodeId)?.parsedAttrs.typeProperties
      ?.noDiagrams === true

  const isNodeAutoCreated = (nodeId: string | null | undefined): boolean => {
    if (!nodeId) return false
    const node = options.state.value.nodes.find(item => item.id === nodeId)
    return (
      node?.parsedAttrs.dpc?.autoCreated === true ||
      node?.parsedAttrs.typeProperties?.autoCreated === true
    )
  }

  const isDescendantNode = (nodeId: string, potentialParentId: string): boolean => {
    const children = options.state.value.nodes.filter(
      item => item.parentNodeId === potentialParentId && !item._isDeleted
    )
    for (const child of children) {
      if (child.id === nodeId) return true
      if (isDescendantNode(nodeId, child.id)) return true
    }
    return false
  }

  /** Узел лежит в Views-ветке sync-модели (defaultDiagramNodeId) или является её корнем. */
  const isNodeInsideViewsBranch = (nodeId: string | null | undefined): boolean => {
    const viewsId = modelSyncConfig.value.defaultDiagramNodeId
    if (!viewsId || !nodeId) return false
    return nodeId === viewsId || isDescendantNode(nodeId, viewsId)
  }

  /**
   * Корневой уровень sync-модели (без родителя или под скрытым корнем):
   * папки и узлы там создаёт только синхронизация.
   */
  const isSyncManagedRootParent = (parentNodeId: string | null): boolean =>
    modelSyncConfig.value.autoManaged &&
    (parentNodeId == null ||
      (treeRootNodeId.value != null && parentNodeId === treeRootNodeId.value))

  const moveOperationTokens = new Map<string, number>()

  const handleMoveNode = async (
    nodeId: string,
    targetNodeId: string | null,
    position: 'above' | 'below' | 'inside'
  ): Promise<void> => {
    if (!canEditModel()) return
    const operationToken = (moveOperationTokens.get(nodeId) ?? 0) + 1
    moveOperationTokens.set(nodeId, operationToken)
    const isCurrentOperation = (): boolean => moveOperationTokens.get(nodeId) === operationToken
    const ensuredParentIds = new Set<string | null>()

    let nodes = options.state.value.nodes
    let movingNode = nodes.find(item => item.id === nodeId)
    if (!movingNode) return
    if (isDirectoryNode(nodeId) && !hasGrant('model.tree.renameDeleteMoveFolder')) return
    if (isNodeAutoCreated(nodeId)) {
      options.setUiError(options.t('models.autoCreatedMoveForbidden'))
      return
    }
    if (isNodeLocked(nodeId)) {
      options.setUiError(options.t('models.folderLocked'))
      return
    }
    if (targetNodeId && (targetNodeId === nodeId || isDescendantNode(targetNodeId, nodeId))) return

    let targetNode = targetNodeId ? nodes.find(item => item.id === targetNodeId) : null
    if (targetNodeId && !targetNode) return
    // В locked-папку кинуть «внутрь» нельзя; исключение — пользовательская папка,
    // переносимая внутрь Views-ветки sync-модели. Элементы в Views-ветку не попадают вовсе.
    if (position === 'inside' && targetNodeId) {
      if (modelSyncConfig.value.autoManaged && isNodeInsideViewsBranch(targetNodeId)) {
        if (!isDirectoryNode(nodeId)) {
          options.setUiError(options.t('models.viewsNodesForbidden'))
          return
        }
      } else if (isNodeLocked(targetNodeId)) {
        options.setUiError(options.t('models.folderLocked'))
        return
      }
    }
    let previousParentNodeId = movingNode.parentNodeId ?? null
    let newParentNodeId = !targetNode
      ? (treeRootNodeId.value ?? null)
      : position === 'inside' && isDirectoryNode(targetNode.id)
        ? targetNode.id
        : (targetNode.parentNodeId ?? null)

    while (true) {
      const missingParentIds = [...new Set([previousParentNodeId, newParentNodeId])].filter(
        parentNodeId => !ensuredParentIds.has(parentNodeId)
      )
      for (const parentNodeId of missingParentIds) {
        if (!(await ensureCompleteSiblingScope(parentNodeId)) || !isCurrentOperation()) return
        ensuredParentIds.add(parentNodeId)
      }
      if (!isCurrentOperation()) return

      nodes = options.state.value.nodes
      movingNode = nodes.find(item => item.id === nodeId)
      if (!movingNode) return
      if (targetNodeId && (targetNodeId === nodeId || isDescendantNode(targetNodeId, nodeId)))
        return
      targetNode = targetNodeId ? nodes.find(item => item.id === targetNodeId) : null
      if (targetNodeId && !targetNode) return

      previousParentNodeId = movingNode.parentNodeId ?? null
      newParentNodeId = !targetNode
        ? (treeRootNodeId.value ?? null)
        : position === 'inside' && isDirectoryNode(targetNode.id)
          ? targetNode.id
          : (targetNode.parentNodeId ?? null)
      if (ensuredParentIds.has(previousParentNodeId) && ensuredParentIds.has(newParentNodeId)) {
        break
      }
    }

    // Корневой уровень sync-модели управляется синхронизацией — перенос туда запрещён;
    // в Views-ветку элементы тоже не попадают (только пользовательские папки).
    if (
      modelSyncConfig.value.autoManaged &&
      (newParentNodeId == null || newParentNodeId === treeRootNodeId.value)
    ) {
      options.setUiError(options.t('models.syncRootForbidden'))
      return
    }
    if (
      modelSyncConfig.value.autoManaged &&
      !isDirectoryNode(nodeId) &&
      newParentNodeId != null &&
      isNodeInsideViewsBranch(newParentNodeId)
    ) {
      options.setUiError(options.t('models.viewsNodesForbidden'))
      return
    }

    const fromIndex = nodes.indexOf(movingNode)
    if (fromIndex < 0) return

    let insertIndex: number

    if (!targetNode) {
      const rootIndices = nodes
        .map((item, index) => ({ item, index }))
        .filter(
          ({ item }) =>
            item.id !== nodeId &&
            !item._isDeleted &&
            (item.parentNodeId ?? null) === newParentNodeId
        )
        .map(({ index }) => index)
      insertIndex = rootIndices.length > 0 ? rootIndices[rootIndices.length - 1]! + 1 : nodes.length
    } else if (position === 'inside' && isDirectoryNode(targetNode.id)) {
      const childIndices = nodes
        .map((item, index) => ({ item, index }))
        .filter(
          ({ item }) =>
            item.id !== nodeId && !item._isDeleted && item.parentNodeId === targetNode.id
        )
        .map(({ index }) => index)
      insertIndex =
        childIndices.length > 0
          ? childIndices[childIndices.length - 1]! + 1
          : nodes.indexOf(targetNode) + 1
    } else {
      const targetIndex = nodes.indexOf(targetNode)
      insertIndex = position === 'above' ? targetIndex : targetIndex + 1
    }

    const parentChanged = movingNode.parentNodeId !== newParentNodeId
    movingNode.parentNodeId = newParentNodeId

    nodes.splice(fromIndex, 1)
    if (fromIndex < insertIndex) insertIndex -= 1
    insertIndex = Math.max(0, Math.min(insertIndex, nodes.length))
    nodes.splice(insertIndex, 0, movingNode)

    const orderChanged = fromIndex !== insertIndex
    if (parentChanged || orderChanged) {
      options.markNodeDirty(movingNode.id)
      for (const parentNodeId of new Set([previousParentNodeId, newParentNodeId])) {
        reindexTreeOrders(parentNodeId)
      }
      syncParentHasChildren(previousParentNodeId)
      syncParentHasChildren(newParentNodeId)
      options.reconcileMaterializedRows?.([
        treeScopeForParent(previousParentNodeId),
        treeScopeForParent(newParentNodeId),
      ])
    }
  }

  const handleMoveDiagram = (diagramId: string, newNodeId: string | null) => {
    const diagram = options.state.value.diagrams.find(
      item => item.id === diagramId && !item._isDeleted
    )
    if (!diagram) return
    const resolvedNodeId = newNodeId ?? treeRootNodeId.value ?? null
    if (diagram.nodeId === resolvedNodeId) return
    // Диаграммы запрещено кидать только в noDiagrams-папки: locked Views-папки их принимают.
    if (isNodeNoDiagrams(resolvedNodeId)) return
    const sync = modelSyncConfig.value
    if (sync.autoManaged) {
      // В sync-модели диаграмму двигает только автор или админ; автор — только внутри
      // Views-ветки (defaultDiagramNodeId), админ — без ограничений (как MCP).
      const admin = isAdmin.value
      const authorOrAdmin =
        admin ||
        (!!currentUser.value?.id && !!diagram.ownerId && diagram.ownerId === currentUser.value.id)
      if (!authorOrAdmin) return
      if (!admin) {
        const viewsId = sync.defaultDiagramNodeId
        if (
          !viewsId ||
          !resolvedNodeId ||
          (resolvedNodeId !== viewsId && !isDescendantNode(resolvedNodeId, viewsId))
        ) {
          return
        }
      }
    }
    const previousNodeId = diagram.nodeId ?? null
    const wasDirty = diagram._isDirty
    const canvas = options.treeHistory?.snapshotCanvas()
    const loadedAtOp = new Set(
      [previousNodeId, resolvedNodeId].filter(
        (id): id is string => !!id && options.state.value.nodes.some(node => node.id === id)
      )
    )
    const folderAlive = (nodeId: string | null): boolean =>
      isTreeFolderAlive(options.state.value.nodes, nodeId, !!nodeId && loadedAtOp.has(nodeId))
    const applyMove = (nodeId: string | null): void => {
      const row = options.state.value.diagrams.find(item => item.id === diagramId)
      if (!row) return
      row.nodeId = nodeId
      options.markDiagramDirty(diagramId)
    }
    applyMove(resolvedNodeId)
    let afterMoveSeq = rowEditSeq(diagramId)
    options.treeHistory?.push(
      {
        undo: () => {
          const row = options.state.value.diagrams.find(item => item.id === diagramId)
          if (!row || !folderAlive(previousNodeId)) return false
          const editedSince = rowEditSeq(diagramId) !== afterMoveSeq
          row.nodeId = previousNodeId
          if (!editedSince) row._isDirty = wasDirty
          else options.markDiagramDirty(diagramId)
        },
        redo: () => {
          if (!folderAlive(resolvedNodeId)) return false
          applyMove(resolvedNodeId)
          afterMoveSeq = rowEditSeq(diagramId)
        },
      },
      canvas
    )
    options.ensureDiagramAttrsLoaded?.(diagram.id)
  }

  const handleRenameNode = (nodeId: string, newName: string) => {
    if (!canEditModel()) return
    if (isDirectoryNode(nodeId) && !hasGrant('model.tree.renameDeleteMoveFolder')) return
    if (isNodeLocked(nodeId)) return
    const node = options.state.value.nodes.find(item => item.id === nodeId)
    const nextName = newName.trim()
    if (!node || !nextName || node.name === nextName) return
    node.name = nextName
    options.markNodeDirty(node.id)
  }

  const handleRenameDiagram = (diagramId: string, newName: string) => {
    if (!canEditModel()) return
    const diagram = options.state.value.diagrams.find(item => item.id === diagramId)
    const trimmedName = newName.trim()
    if (!diagram || !trimmedName) return
    if (diagram.name === trimmedName) return

    const oldNameNormalized = diagram.name.trim().toLowerCase()
    for (const row of options.state.value.diagrams) {
      if (row._isDeleted) continue
      if (row.modelId !== diagram.modelId) continue
      if (row.name.trim().toLowerCase() !== oldNameNormalized) continue
      if (row.name === trimmedName) continue
      row.name = trimmedName
      options.markDiagramDirty(row.id)
    }
  }

  return {
    createNodeModal,
    showCreateNodeModal,
    createNodePending,
    newNodeName,
    newNodeTypeId,
    showCreateDiagramModal,
    createDiagramNodeId,
    newDiagramName,
    newDiagramVersion,
    newDiagramNotationId,
    diagramTrashConflict,
    createDiagramPending,
    hasDiagramNameVersionConflict,
    directoryNodeType,
    nonDirectoryNodeTypes,
    nodeTypeDefaultDirectoryById,
    createNodeModalTitle,
    nodeTypeSearchQuery,
    nodeTypeDropdownOpen,
    filteredNodeTypes,
    selectedNodeTypeName,
    treeRootNodeId,
    modelSyncConfig,
    treeScopeForParent,
    resolveTreeParentId,
    ensureCompleteSiblingScope,
    canCreateNodeFromModal,
    getNextTreeOrderForParent,
    ensureDirectoryPath,
    reindexTreeOrders,
    openCreateFolder,
    openCreateRegularNode,
    createNode,
    openCreateDiagram,
    createDiagram,
    createDiagramWithBumpedVersion,
    createDiagramReplacingDeleted,
    isDirectoryNode,
    isNodeInsideViewsBranch,
    isSyncManagedRootParent,
    handleMoveNode,
    handleMoveDiagram,
    handleRenameNode,
    handleRenameDiagram,
    isNodeLocked,
  }
}

/**
 * Фабрика локальной (_isNew) ноды дерева: базовые attrs из parseNodeAttrs(null)
 * плюс treeOrder, затем defaults каталога типов/компонентов. Общая для модального
 * создания (useModelTreeOperations.createNode) и вставки скопированного узла
 * (ModelEditor.handlePasteNode).
 */
export function createLocalNodeFor(
  state: Ref<ModelEditorState>,
  input: {
    id: string
    name: string
    nodeTypeId: string
    parentNodeId: string | null
    treeOrder: number
  }
): EditorNode {
  const node: EditorNode = {
    id: input.id,
    name: input.name,
    modelId: state.value.modelId,
    ownerId: state.value.ownerId,
    nodeTypeId: input.nodeTypeId,
    parentNodeId: input.parentNodeId,
    createdAt: null,
    updatedAt: null,
    parsedAttrs: {
      ...parseNodeAttrs(null),
      treeOrder: input.treeOrder,
    },
    _isNew: true,
  }
  applyDefaultsToEditorNode(node, state.value)
  return node
}
