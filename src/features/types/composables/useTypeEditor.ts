import { ref, computed, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiGet, apiPost, apiPut, apiDelete } from '@/composables/useApi'
import { fetchAllPages } from '@/api/fetchAllPages'
import { listParams } from '@/api/queryHelpers'
import { useAuth } from '@/composables/useAuth'
import { useSaveState } from '@/composables/useSaveState'
import {
  normalizeOwnerId,
  resolveOwnerDisplayNames,
  resolveOwnerLabel,
} from '@/utils/resolveOwnerNames'
import { parseTypeAttrs, serializeTypeAttrs } from '@/domain/attrs/notationAttrs'
import {
  normalizeUniqueBy,
  parseDiagramTypeAttrs,
  serializeDiagramTypeAttrs,
} from '@/domain/attrs/diagramTypeAttrs'
import { useCustomPropertyEditor } from '@/composables/useCustomPropertyEditor'
import { createId } from '@/utils/createId'
import { formatTypeOperationError } from '@/utils/formatEntityError'
import type { TypeParsedAttrs } from '../../notations/types'
import type {
  NodeTypeResponse,
  NodeTypeRequest,
  NodeTypeUpdateRequest,
  LinkTypeResponse,
  LinkTypeRequest,
  LinkTypeUpdateRequest,
  DiagramTypeResponse,
  ComponentResponse,
  RelationResponse,
} from '@/types/api'
import type { AccessPermission, PaginatedResponse, NotationData } from '@/types/entities'
import { paginatedContent } from '@/utils/paginatedResponse'
import { resolvePaletteIconName, type PaletteIconAttrs } from '@/utils/paletteIcon'

export type TypeKind = 'node' | 'link' | 'diagram'

const TYPE_ENDPOINTS: Record<TypeKind, string> = {
  node: '/node-types',
  link: '/link-types',
  diagram: '/diagram-types',
}

/** attrs типа: у типов диаграмм свой формат `{ tags, customProperties, uniqueBy }` */
export function parseTypeItemAttrs(kind: TypeKind, raw: string | null): TypeParsedAttrs {
  if (kind !== 'diagram') return parseTypeAttrs(raw)
  const attrs = parseDiagramTypeAttrs(raw)
  return {
    tags: attrs.tags,
    customProperties: attrs.customProperties,
    uniqueBy: attrs.uniqueBy,
    notationIds: attrs.notationIds,
    allowedNodeTypeIds: attrs.allowedNodeTypeIds,
    allowedLinkTypeIds: attrs.allowedLinkTypeIds,
    ...(attrs.documentFileId ? { documentFileId: attrs.documentFileId } : {}),
  }
}

export function serializeTypeItemAttrs(kind: TypeKind, attrs: TypeParsedAttrs): string {
  if (kind !== 'diagram') return serializeTypeAttrs(attrs)
  return serializeDiagramTypeAttrs(attrs)
}

export interface TypeItem {
  id: string
  name: string
  ownerId: string
  ownerEmail?: string | null
  ownerDisplayName?: string | null
  accessPermission?: AccessPermission | null
  canEdit?: boolean | null
  kind: TypeKind
  parsedAttrs: TypeParsedAttrs
  _isNew?: boolean
  _isDirty?: boolean
}

function toTypeItem(
  resp: NodeTypeResponse | LinkTypeResponse | DiagramTypeResponse,
  kind: TypeKind
): TypeItem {
  return {
    id: resp.id,
    name: resp.name,
    ownerId: resp.ownerId,
    ownerEmail: resp.ownerEmail ?? null,
    ownerDisplayName: resp.ownerDisplayName ?? null,
    accessPermission: resp.accessPermission ?? null,
    canEdit: resp.canEdit ?? null,
    kind,
    parsedAttrs: parseTypeItemAttrs(kind, resp.attrs ?? null),
  }
}

export function useTypeEditor() {
  const { t } = useI18n()
  const { currentUser } = useAuth()
  const currentUserId = computed(() => currentUser.value?.id ?? null)

  const nodeTypes: Ref<TypeItem[]> = ref([])
  const linkTypes: Ref<TypeItem[]> = ref([])
  const diagramTypes: Ref<TypeItem[]> = ref([])

  function listFor(kind: TypeKind): Ref<TypeItem[]> {
    if (kind === 'node') return nodeTypes
    if (kind === 'link') return linkTypes
    return diagramTypes
  }
  const selectedTypeId = ref<string | null>(null)
  const isLoading = ref(false)
  const {
    isSaving,
    saveError,
    saveSuccess,
    saveProgress,
    startSave,
    completeSave,
    failSave,
    finishSave,
  } = useSaveState()
  const ownerDisplayNames: Ref<Map<string, string>> = ref(new Map())

  const selectedType = computed(() => {
    if (!selectedTypeId.value) return null
    return (
      nodeTypes.value.find(t => t.id === selectedTypeId.value) ??
      linkTypes.value.find(t => t.id === selectedTypeId.value) ??
      diagramTypes.value.find(t => t.id === selectedTypeId.value) ??
      null
    )
  })

  function markTypeDirty(item: TypeItem): void {
    if (item._isNew) return
    item._isDirty = true
  }

  const isDirty = computed(() => {
    const item = selectedType.value
    if (!item) return false
    return Boolean(item._isNew || item._isDirty)
  })

  function collectOwnerIds(extraOwnerId?: string | null): string[] {
    const ids = [...nodeTypes.value, ...linkTypes.value, ...diagramTypes.value].map(
      item => item.ownerId
    )
    if (extraOwnerId) ids.push(extraOwnerId)
    return ids
  }

  watch(
    () => selectedType.value?.ownerId,
    async ownerId => {
      if (!ownerId) return
      const fallback = t('common.unknownUser')
      const key = normalizeOwnerId(ownerId)
      const cached = ownerDisplayNames.value.get(key)
      if (cached && cached !== fallback) return
      await loadOwnerDisplayNames([ownerId])
    }
  )

  watch(
    () => [
      currentUser.value?.id,
      currentUser.value?.email,
      currentUser.value?.firstName,
      currentUser.value?.lastName,
    ],
    async () => {
      const ids = collectOwnerIds(selectedType.value?.ownerId)
      if (ids.length === 0) return
      await loadOwnerDisplayNames(ids)
    }
  )

  async function loadAll() {
    isLoading.value = true
    saveError.value = null
    try {
      const query = listParams()

      const [nodeResult, linkResult, diagramResult] = await Promise.all([
        apiGet<PaginatedResponse<NodeTypeResponse>>(`/node-types?${query.toString()}`),
        apiGet<PaginatedResponse<LinkTypeResponse>>(`/link-types?${query.toString()}`),
        apiGet<PaginatedResponse<DiagramTypeResponse>>(`/diagram-types?${query.toString()}`),
      ])

      if (nodeResult.success) {
        nodeTypes.value = paginatedContent(nodeResult.data).map(r => toTypeItem(r, 'node'))
      }
      if (linkResult.success) {
        linkTypes.value = paginatedContent(linkResult.data).map(r => toTypeItem(r, 'link'))
      }
      // Бэкенд без /diagram-types: группа остаётся пустой, остальные типы работают.
      if (diagramResult?.success) {
        diagramTypes.value = paginatedContent(diagramResult.data).map(r => toTypeItem(r, 'diagram'))
      }

      const allTypes = [...nodeTypes.value, ...linkTypes.value, ...diagramTypes.value]
      await loadOwnerDisplayNames(allTypes.map(item => item.ownerId))
    } finally {
      isLoading.value = false
    }
  }

  async function loadOwnerDisplayNames(ownerIds: string[]): Promise<void> {
    ownerDisplayNames.value = await resolveOwnerDisplayNames(
      ownerIds,
      ownerDisplayNames.value,
      currentUser.value,
      t('common.unknownUser')
    )
  }

  const selectedTypeOwnerName = computed(() => {
    const type = selectedType.value
    const fallback = t('common.unknownUser')
    if (!type?.ownerId) return fallback
    return resolveOwnerLabel(
      ownerDisplayNames.value,
      type.ownerId,
      currentUser.value,
      fallback,
      type.ownerEmail,
      type.ownerDisplayName
    )
  })

  function selectType(id: string | null) {
    selectedTypeId.value = id
  }

  function addType(kind: TypeKind) {
    const item: TypeItem = {
      id: createId(),
      name: '',
      ownerId: currentUser.value?.id ?? '',
      kind,
      parsedAttrs:
        kind === 'diagram'
          ? { tags: [], customProperties: [], uniqueBy: [] }
          : { customProperties: [] },
      _isNew: true,
    }
    listFor(kind).value.push(item)
    selectedTypeId.value = item.id
  }

  async function saveType(item: TypeItem): Promise<boolean> {
    startSave()

    const attrs = serializeTypeItemAttrs(item.kind, item.parsedAttrs)
    const requestOwnerId = item.ownerId || undefined
    const endpoint = TYPE_ENDPOINTS[item.kind]
    const list = listFor(item.kind)

    try {
      if (item._isNew) {
        const body: NodeTypeRequest | LinkTypeRequest = {
          name: item.name,
          ownerId: requestOwnerId,
          attrs,
        }
        const result = await apiPost<NodeTypeResponse | LinkTypeResponse>(endpoint, body)
        if (!result.success) {
          failSave(formatTypeOperationError('save', result.error.status, result.error.message))
          return false
        }
        const idx = list.value.findIndex(t => t.id === item.id)
        if (idx !== -1) {
          const updated = toTypeItem(result.data, item.kind)
          list.value[idx] = updated
          if (selectedTypeId.value === item.id) {
            selectedTypeId.value = updated.id
          }
        }
      } else {
        const body: NodeTypeUpdateRequest | LinkTypeUpdateRequest = { name: item.name, attrs }
        const result = await apiPut<NodeTypeResponse | LinkTypeResponse>(
          `${endpoint}/${item.id}`,
          body
        )
        if (!result.success) {
          failSave(formatTypeOperationError('save', result.error.status, result.error.message))
          return false
        }
        const idx = list.value.findIndex(t => t.id === item.id)
        if (idx !== -1) {
          list.value[idx] = toTypeItem(result.data, item.kind)
        }
      }
      completeSave()
      return true
    } finally {
      finishSave()
    }
  }

  async function deleteType(item: TypeItem): Promise<boolean> {
    if (item._isNew) {
      removeLocal(item)
      return true
    }

    startSave()

    try {
      const path = `${TYPE_ENDPOINTS[item.kind]}/${item.id}`
      const result = await apiDelete<void>(path)
      if (!result.success) {
        failSave(formatTypeOperationError('delete', result.error.status, result.error.message))
        return false
      }
      removeLocal(item)
      completeSave()
      return true
    } finally {
      finishSave()
    }
  }

  function removeLocal(item: TypeItem) {
    const list = listFor(item.kind)
    list.value = list.value.filter(t => t.id !== item.id)
    if (selectedTypeId.value === item.id) {
      selectedTypeId.value = null
    }
  }

  const customPropertyEditor = useCustomPropertyEditor({
    selectedItem: selectedType,
    onMutateItem: (id, apply) => {
      const item =
        nodeTypes.value.find(entry => entry.id === id) ??
        linkTypes.value.find(entry => entry.id === id) ??
        diagramTypes.value.find(entry => entry.id === id)
      if (!item) return
      apply(item)
      if (item.kind === 'diagram') syncUniqueBy(item)
      markTypeDirty(item)
    },
  })

  /** uniqueBy ссылается на имена обязательных свойств: убираем ставшие недопустимыми. */
  function syncUniqueBy(item: TypeItem): void {
    if (item.kind !== 'diagram' || !item.parsedAttrs.uniqueBy) return
    const next = normalizeUniqueBy(
      item.parsedAttrs.uniqueBy,
      item.parsedAttrs.customProperties ?? []
    )
    if (next.length !== item.parsedAttrs.uniqueBy.length) item.parsedAttrs.uniqueBy = next
  }

  type DiagramTypeIdListKey = 'notationIds' | 'allowedNodeTypeIds' | 'allowedLinkTypeIds'

  /** Ограничения типа диаграммы: нотации, типы нод, типы связей. Пустой список = без ограничения. */
  function setDiagramTypeIdList(item: TypeItem, key: DiagramTypeIdListKey, ids: string[]): void {
    if (item.kind !== 'diagram') return
    item.parsedAttrs[key] = [...new Set(ids.filter(Boolean))]
    markTypeDirty(item)
  }

  /** Нотации для мультивыбора в типе диаграммы (грузятся при первом выборе такого типа). */
  const notationOptions: Ref<{ id: string; label: string }[]> = ref([])
  let notationOptionsLoaded = false
  async function loadNotationOptions(): Promise<void> {
    if (notationOptionsLoaded) return
    notationOptionsLoaded = true
    try {
      const notations = await fetchAllPages<NotationData>('/notations')
      notationOptions.value = notations.map(n => ({ id: n.id, label: `${n.name} (${n.version})` }))
    } catch {
      notationOptionsLoaded = false
    }
  }

  function setUniqueBy(item: TypeItem, names: string[]): void {
    if (item.kind !== 'diagram') return
    item.parsedAttrs.uniqueBy = normalizeUniqueBy(names, item.parsedAttrs.customProperties ?? [])
    markTypeDirty(item)
  }

  function addCustomProperty(_item?: TypeItem) {
    customPropertyEditor.addCustomProperty()
  }

  function removeCustomProperty(_item: TypeItem | undefined, propertyId: string) {
    customPropertyEditor.removeCustomProperty(propertyId)
  }

  // --- Type usages ---

  function parseIconFromAttrs(attrs: string | null | undefined): string | undefined {
    if (attrs == null) return undefined
    try {
      const parsed = JSON.parse(attrs) as { icon?: string }
      const v = parsed?.icon
      return typeof v === 'string' && v.trim() ? v.trim() : undefined
    } catch {
      return undefined
    }
  }

  /** Иконка для палитры: paletteMaterialIcon ?? diagramStyle.iconName ?? widgets */
  function parsePaletteIconFromAttrs(attrs: string | null | undefined): string {
    if (attrs == null) return 'widgets'
    try {
      return resolvePaletteIconName(JSON.parse(attrs) as PaletteIconAttrs)
    } catch {
      return 'widgets'
    }
  }

  interface UsageElement {
    id: string
    name: string
    version: string
    /** Иконка для палитры (paletteMaterialIcon ?? diagramStyle.iconName ?? widgets) */
    icon: string
  }

  interface UsageGroup {
    notationId: string
    notationName: string
    notationIcon?: string
    elements: UsageElement[]
  }

  const typeUsages: Ref<UsageGroup[]> = ref([])
  const isLoadingUsages = ref(false)

  async function loadUsages(item: TypeItem) {
    // Использование типа диаграммы видно только серверу (permanent delete → 409).
    if (item._isNew || item.kind === 'diagram') {
      typeUsages.value = []
      return
    }

    isLoadingUsages.value = true
    try {
      // Only active (non-deleted) notations appear in /notations. Components/relations of
      // soft-deleted notations can still be listed (admin bypass / diagram ACL path) — those
      // must not hide the delete button or show as live usages.
      const [notations, allElements] = await Promise.all([
        fetchAllPages<NotationData>('/notations'),
        item.kind === 'node'
          ? fetchAllPages<ComponentResponse>('/components')
          : fetchAllPages<RelationResponse>('/relations'),
      ])

      const notationsMap = new Map<string, { name: string; icon?: string }>()
      for (const n of notations) {
        notationsMap.set(n.id, {
          name: `${n.name} (${n.version})`,
          icon: parseIconFromAttrs(n.attrs),
        })
      }

      const matched = allElements.filter(el => {
        if (item.kind === 'node') {
          return (el as ComponentResponse).nodeTypeId === item.id
        }
        return (el as RelationResponse).linkTypeId === item.id
      })

      const grouped = new Map<string, UsageElement[]>()
      for (const el of matched) {
        const notId = (el as ComponentResponse).notationId ?? (el as RelationResponse).notationId
        // Skip components/relations whose notation is soft-deleted or not visible.
        if (!notationsMap.has(notId)) continue
        if (!grouped.has(notId)) {
          grouped.set(notId, [])
        }
        grouped.get(notId)!.push({
          id: el.id,
          name: el.name,
          version: el.version,
          icon: parsePaletteIconFromAttrs(el.attrs),
        })
      }

      typeUsages.value = Array.from(grouped.entries()).map(([notationId, elements]) => {
        const notation = notationsMap.get(notationId)!
        return {
          notationId,
          notationName: notation.name,
          notationIcon: notation.icon,
          elements,
        }
      })
    } catch {
      typeUsages.value = []
    } finally {
      isLoadingUsages.value = false
    }
  }

  watch(selectedTypeId, () => {
    const item = selectedType.value
    if (item?.kind === 'diagram') void loadNotationOptions()
    if (item) {
      loadUsages(item)
    } else {
      typeUsages.value = []
    }
  })

  return {
    currentUserId,
    nodeTypes,
    linkTypes,
    diagramTypes,
    selectedType,
    selectedTypeId,
    isLoading,
    isSaving,
    saveError,
    saveSuccess,
    saveProgress,
    ownerDisplayNames,
    selectedTypeOwnerName,
    loadAll,
    selectType,
    markTypeDirty,
    addType,
    saveType,
    deleteType,
    addCustomProperty,
    removeCustomProperty,
    setUniqueBy,
    syncUniqueBy,
    setDiagramTypeIdList,
    notationOptions,
    loadNotationOptions,
    typeUsages,
    isLoadingUsages,
    loadUsages,
    isDirty,
  }
}
