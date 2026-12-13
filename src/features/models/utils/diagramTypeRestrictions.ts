import type { EditorDiagram } from '../types'
import type { DiagramTypeInfo } from './diagramTypes'
import {
  isDiagramEdgeInstancePersisted,
  isDiagramNodeInstancePersisted,
} from './persistedDiagramInstances'

type NamedType = { id: string; name: string }
type NodeLike = { id: string; name: string; nodeTypeId: string; _isDeleted?: boolean }
type LinkLike = { id: string; linkTypeId: string; _isDeleted?: boolean }

const hasList = (ids: readonly string[] | undefined): ids is readonly string[] =>
  !!ids && ids.length > 0

/** Тип диаграммы разрешён для нотации (пустой `notationIds` = любая нотация). */
export const isNotationAllowedForType = (
  type: Pick<DiagramTypeInfo, 'notationIds'>,
  notationId: string | null | undefined
): boolean => !hasList(type.notationIds) || (!!notationId && type.notationIds.includes(notationId))

/** Типы диаграмм, которые можно выбрать для нотации. */
export const diagramTypesForNotation = <T extends Pick<DiagramTypeInfo, 'notationIds'>>(
  types: readonly T[],
  notationId: string | null | undefined
): T[] => types.filter(type => isNotationAllowedForType(type, notationId))

export const isNodeTypeAllowed = (
  type: Pick<DiagramTypeInfo, 'allowedNodeTypeIds'> | null | undefined,
  nodeTypeId: string
): boolean =>
  !type || !hasList(type.allowedNodeTypeIds) || type.allowedNodeTypeIds.includes(nodeTypeId)

export const isLinkTypeAllowed = (
  type: Pick<DiagramTypeInfo, 'allowedLinkTypeIds'> | null | undefined,
  linkTypeId: string
): boolean =>
  !type || !hasList(type.allowedLinkTypeIds) || type.allowedLinkTypeIds.includes(linkTypeId)

/** Палитра на диаграмме с ограниченным типом: только компоненты разрешённых типов нод. */
export const filterPaletteComponentsByNodeTypes = <T extends { nodeTypeId: string }>(
  components: readonly T[],
  allowedNodeTypeIds: readonly string[] | null | undefined
): T[] =>
  allowedNodeTypeIds && allowedNodeTypeIds.length > 0
    ? components.filter(component => allowedNodeTypeIds.includes(component.nodeTypeId))
    : [...components]

/** Имена разрешённых типов для подсказки; неизвестные id пропускаются. */
export const allowedTypeNames = (
  ids: readonly string[] | undefined,
  catalog: readonly NamedType[]
): string => {
  const byId = new Map(catalog.map(item => [item.id, item.name]))
  return (ids ?? [])
    .map(id => byId.get(id))
    .filter((name): name is string => !!name)
    .join(', ')
}

export type ElementNotAllowedHint = {
  key: 'diagramTypes.nodeTypeNotAllowed' | 'diagramTypes.linkTypeNotAllowed'
  params: Record<string, string>
}

/** Подсказка при отказе добавить элемент недопустимого типа или null, если можно. */
export const nodeTypeNotAllowedHint = (input: {
  type: DiagramTypeInfo | null | undefined
  nodeTypeId: string
  nodeTypes: readonly NamedType[]
}): ElementNotAllowedHint | null => {
  const { type } = input
  if (!type || isNodeTypeAllowed(type, input.nodeTypeId)) return null
  return {
    key: 'diagramTypes.nodeTypeNotAllowed',
    params: {
      nodeType:
        input.nodeTypes.find(item => item.id === input.nodeTypeId)?.name ?? input.nodeTypeId,
      type: type.name,
      allowed: allowedTypeNames(type.allowedNodeTypeIds, input.nodeTypes),
    },
  }
}

export const linkTypeNotAllowedHint = (input: {
  type: DiagramTypeInfo | null | undefined
  linkTypeId: string
  linkTypes: readonly NamedType[]
}): ElementNotAllowedHint | null => {
  const { type } = input
  if (!type || isLinkTypeAllowed(type, input.linkTypeId)) return null
  return {
    key: 'diagramTypes.linkTypeNotAllowed',
    params: {
      linkType:
        input.linkTypes.find(item => item.id === input.linkTypeId)?.name ?? input.linkTypeId,
      type: type.name,
      allowed: allowedTypeNames(type.allowedLinkTypeIds, input.linkTypes),
    },
  }
}

export type DisallowedInstance = {
  kind: 'node' | 'link'
  instanceId: string
  entityId: string
  /** Имя ноды или «источник → цель» для связи */
  label: string
  typeName: string
  /** Экземпляр уже был в сохранённых attrs диаграммы */
  persisted: boolean
}

/**
 * Экземпляры диаграммы, тип элемента которых не разрешён типом диаграммы.
 * Проверяются только экземпляры, ссылающиеся на загруженные ноды и связи модели: заметки,
 * контейнеры и прочие экземпляры без реальной ноды/связи ограничение не затрагивает,
 * незагруженные элементы проверит сервер.
 */
export const collectDisallowedInstances = (input: {
  diagram: Pick<EditorDiagram, 'id' | 'parsedAttrs'>
  type: DiagramTypeInfo
  nodes: readonly NodeLike[]
  links: readonly LinkLike[]
  nodeTypes: readonly NamedType[]
  linkTypes: readonly NamedType[]
}): DisallowedInstance[] => {
  const { diagram, type } = input
  const out: DisallowedInstance[] = []
  const checkNodes = hasList(type.allowedNodeTypeIds)
  const checkLinks = hasList(type.allowedLinkTypeIds)
  if (!checkNodes && !checkLinks) return out
  const nodeById = new Map(input.nodes.filter(n => !n._isDeleted).map(n => [n.id, n]))
  const allNodeById = new Map(input.nodes.map(n => [n.id, n]))
  const linkById = new Map(input.links.filter(l => !l._isDeleted).map(l => [l.id, l]))
  const typeName = (catalog: readonly NamedType[], id: string) =>
    catalog.find(item => item.id === id)?.name ?? id

  if (checkNodes) {
    for (const instance of diagram.parsedAttrs.instances.nodes) {
      const node = nodeById.get(instance.modelNodeId)
      if (!node || isNodeTypeAllowed(type, node.nodeTypeId)) continue
      out.push({
        kind: 'node',
        instanceId: instance.id,
        entityId: node.id,
        label: node.name,
        typeName: typeName(input.nodeTypes, node.nodeTypeId),
        persisted: isDiagramNodeInstancePersisted(diagram.id, instance.id),
      })
    }
  }
  if (checkLinks) {
    for (const edge of diagram.parsedAttrs.instances.edges) {
      const link = linkById.get(edge.modelLinkId)
      if (!link || isLinkTypeAllowed(type, link.linkTypeId)) continue
      const source = allNodeById.get((link as { sourceId?: string }).sourceId ?? '')?.name ?? '?'
      const target = allNodeById.get((link as { targetId?: string }).targetId ?? '')?.name ?? '?'
      out.push({
        kind: 'link',
        instanceId: edge.id,
        entityId: link.id,
        label: `${source} → ${target}`,
        typeName: typeName(input.linkTypes, link.linkTypeId),
        persisted: isDiagramEdgeInstancePersisted(diagram.id, edge.id),
      })
    }
  }
  return out
}

/** `Node A (Application Component), X → Y (Flow)` */
export const formatDisallowedInstances = (
  items: readonly DisallowedInstance[],
  limit = 10
): string => {
  const parts = items.slice(0, limit).map(item => `${item.label} (${item.typeName})`)
  if (items.length > limit) parts.push(`+${items.length - limit}`)
  return parts.join(', ')
}

/**
 * Тип диаграммы назначен или сменён с последнего сохранения: тогда сервер проверяет все
 * экземпляры, иначе только новые.
 */
export const isDiagramTypeChangedSinceSave = (
  diagram: Pick<EditorDiagram, 'diagramTypeId' | '_savedDiagramTypeId' | '_isNew'>
): boolean => {
  if (diagram._isNew) return true
  if (diagram._savedDiagramTypeId === undefined) return false
  return (diagram.diagramTypeId ?? null) !== (diagram._savedDiagramTypeId ?? null)
}

type ServerElement = {
  id?: unknown
  name?: unknown
  nodeTypeName?: unknown
  linkTypeName?: unknown
}

/**
 * Тела 400 `diagram_type_element_not_allowed` и `diagram_type_notation_not_allowed`.
 * Возвращает список элементов для сообщения или null, если это другая ошибка.
 */
export const parseDiagramTypeRestrictionError = (
  details: unknown
):
  | { error: 'diagram_type_element_not_allowed'; elements: string }
  | { error: 'diagram_type_notation_not_allowed' }
  | null => {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null
  const record = details as Record<string, unknown>
  if (record.error === 'diagram_type_notation_not_allowed') {
    return { error: 'diagram_type_notation_not_allowed' }
  }
  if (record.error !== 'diagram_type_element_not_allowed') return null
  const describe = (rows: unknown, typeKey: 'nodeTypeName' | 'linkTypeName'): string[] =>
    (Array.isArray(rows) ? (rows as ServerElement[]) : []).map(row => {
      const name = typeof row.name === 'string' && row.name ? row.name : String(row.id ?? '?')
      const typeName = typeof row[typeKey] === 'string' ? row[typeKey] : ''
      return typeName ? `${name} (${typeName})` : name
    })
  return {
    error: 'diagram_type_element_not_allowed',
    elements: [
      ...describe(record.nodes, 'nodeTypeName'),
      ...describe(record.links, 'linkTypeName'),
    ].join(', '),
  }
}
