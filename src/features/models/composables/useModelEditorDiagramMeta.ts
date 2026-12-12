import { computed, type ComputedRef, type Ref } from 'vue'
import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import type { EditorDiagram, EditorNode, EditorLink, ModelEditorState } from '../types'
import { diagramTypeBadgeLabel, typePropertiesForType } from '../utils/diagramTypes'
import {
  diagramTypesForNotation,
  linkTypeNotAllowedHint,
  nodeTypeNotAllowedHint,
} from '../utils/diagramTypeRestrictions'
import { useDiagramTypesCatalog } from './useDiagramTypesCatalog'

/**
 * Типы диаграмм в редакторе модели: бейджи и ограничение палитры.
 */
export function useModelEditorDiagramMeta(options: {
  state: Ref<ModelEditorState>
  activeDiagram: ComputedRef<EditorDiagram | null>
  newDiagramNotationId: Ref<string>
  t: (key: string, params?: Record<string, unknown>) => string
  markDiagramDirty: (diagramId: string) => void
}) {
  const catalog = useDiagramTypesCatalog()

  const newDiagramTypeOptions = computed(() =>
    diagramTypesForNotation(catalog.diagramTypeList.value, options.newDiagramNotationId.value).map(
      type => ({ id: type.id, label: type.name })
    )
  )

  const diagramTypeOptions = computed(() => {
    const diagram = options.activeDiagram.value
    const list = diagramTypesForNotation(catalog.diagramTypeList.value, diagram?.notationId)
    const current = catalog.findDiagramTypeInfo(diagram?.diagramTypeId)
    if (current && !list.includes(current)) list.push(current)
    return list.map(type => ({ id: type.id, label: type.name }))
  })

  const badgeFor = (diagram: EditorDiagram): string | null => {
    if (!diagram.diagramTypeId) return null
    const type = catalog.findDiagramTypeInfo(diagram.diagramTypeId)
    if (!type) return null
    return diagramTypeBadgeLabel(type, diagram.parsedAttrs.typeProperties)
  }

  const diagramTypeBadges = computed(() => {
    const out = new Map<string, string>()
    for (const diagram of options.state.value.diagrams) {
      if (diagram._isDeleted) continue
      const label = badgeFor(diagram)
      if (label) out.set(diagram.id, label)
    }
    return out
  })

  const activeDiagramTypeBadge = computed(() =>
    options.activeDiagram.value ? badgeFor(options.activeDiagram.value) : null
  )

  const activeDiagramType = computed(() =>
    catalog.findDiagramTypeInfo(options.activeDiagram.value?.diagramTypeId)
  )

  const activeDiagramTypeSchema = computed<CustomProperty[]>(
    () => activeDiagramType.value?.customProperties.filter(property => !property.system) ?? []
  )

  const nodeTypeNotAllowedMessage = (nodeTypeId: string): string | null => {
    const hint = nodeTypeNotAllowedHint({
      type: activeDiagramType.value,
      nodeTypeId,
      nodeTypes: options.state.value.nodeTypes,
    })
    return hint ? options.t(hint.key, hint.params) : null
  }

  const linkTypeNotAllowedMessage = (linkTypeId: string): string | null => {
    const hint = linkTypeNotAllowedHint({
      type: activeDiagramType.value,
      linkTypeId,
      linkTypes: options.state.value.linkTypes,
    })
    return hint ? options.t(hint.key, hint.params) : null
  }

  const paletteAllowedNodeTypeIds = computed<string[] | null>(() => {
    const ids = activeDiagramType.value?.allowedNodeTypeIds
    return ids && ids.length > 0 ? ids : null
  })

  const setActiveDiagramType = (typeId: string): void => {
    const diagram = options.activeDiagram.value
    if (!diagram || diagram._attrsPending) return
    const nextId = typeId || null
    if ((diagram.diagramTypeId ?? null) === nextId) return
    const type = catalog.findDiagramTypeInfo(nextId)
    diagram.diagramTypeId = type ? type.id : null
    const next = typePropertiesForType(diagram.parsedAttrs.typeProperties, type)
    if (Object.keys(next).length > 0) diagram.parsedAttrs.typeProperties = next
    else delete diagram.parsedAttrs.typeProperties
    options.markDiagramDirty(diagram.id)
  }

  const setActiveDiagramTypeProperty = (key: string, value: unknown): void => {
    const diagram = options.activeDiagram.value
    if (!diagram || diagram._attrsPending) return
    const current = diagram.parsedAttrs.typeProperties ?? {}
    if (Object.is(current[key], value)) return
    diagram.parsedAttrs.typeProperties = { ...current, [key]: value }
    options.markDiagramDirty(diagram.id)
  }

  return {
    ...catalog,
    newDiagramTypeOptions,
    diagramTypeOptions,
    diagramTypeBadges,
    activeDiagramTypeBadge,
    activeDiagramTypeSchema,
    paletteAllowedNodeTypeIds,
    nodeTypeNotAllowedMessage,
    linkTypeNotAllowedMessage,
    setActiveDiagramType,
    setActiveDiagramTypeProperty,
  }
}
