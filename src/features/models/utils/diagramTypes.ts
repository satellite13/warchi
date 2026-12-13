import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import { parseDiagramTypeAttrs, normalizeUniqueBy } from '@/domain/attrs/diagramTypeAttrs'
import { isCustomPropertyValueFilled } from '@/domain/attrs/customPropertyValues'
import type { DiagramTypeResponse } from '@/types/api'
import type { EditorDiagram } from '../types'
import {
  collectDisallowedInstances,
  formatDisallowedInstances,
  isDiagramTypeChangedSinceSave,
  isNotationAllowedForType,
} from './diagramTypeRestrictions'

/** Тип диаграммы из каталога с разобранной схемой. */
export type DiagramTypeInfo = {
  id: string
  name: string
  customProperties: CustomProperty[]
  uniqueBy: string[]
  /** Пусто или нет — без ограничения */
  notationIds?: string[]
  allowedNodeTypeIds?: string[]
  allowedLinkTypeIds?: string[]
}

export const toDiagramTypeInfo = (row: DiagramTypeResponse): DiagramTypeInfo => {
  const attrs = parseDiagramTypeAttrs(row.attrs ?? null)
  return {
    id: row.id,
    name: row.name,
    customProperties: attrs.customProperties,
    uniqueBy: normalizeUniqueBy(attrs.uniqueBy, attrs.customProperties),
    notationIds: attrs.notationIds,
    allowedNodeTypeIds: attrs.allowedNodeTypeIds,
    allowedLinkTypeIds: attrs.allowedLinkTypeIds,
  }
}

/** Значение свойства для сравнения `uniqueBy` и бейджа: строка после trim, регистр учитывается. */
export const uniqueValueText = (value: unknown): string => {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** `Deployment · P0718 · prod`: имя типа и непустые значения `uniqueBy` по порядку. */
export const diagramTypeBadgeLabel = (
  type: Pick<DiagramTypeInfo, 'name' | 'uniqueBy'>,
  typeProperties: Record<string, unknown> | undefined
): string => {
  const parts = [type.name]
  for (const name of type.uniqueBy) {
    const text = uniqueValueText(typeProperties?.[name])
    if (text) parts.push(text)
  }
  return parts.join(' · ')
}

/**
 * Значения свойств при выборе или смене типа: остаются только ключи схемы нового типа,
 * пустые дополняются значениями по умолчанию.
 */
export const typePropertiesForType = (
  previous: Record<string, unknown> | undefined,
  type: Pick<DiagramTypeInfo, 'customProperties'> | null
): Record<string, unknown> => {
  if (!type) return {}
  const out: Record<string, unknown> = {}
  for (const property of type.customProperties) {
    if (!property.name) continue
    if (previous && Object.prototype.hasOwnProperty.call(previous, property.name)) {
      out[property.name] = previous[property.name]
    } else if (property.type === 'enum' && property.enumDefault) {
      out[property.name] = property.enumDefault
    } else if (property.defaultValue !== undefined) {
      out[property.name] = property.defaultValue
    }
  }
  return out
}

/** Первое незаполненное обязательное свойство типа или null. */
export const findMissingRequiredTypeProperty = (
  type: Pick<DiagramTypeInfo, 'customProperties'>,
  typeProperties: Record<string, unknown> | undefined
): CustomProperty | null =>
  type.customProperties.find(
    property =>
      property.required &&
      !property.system &&
      !isCustomPropertyValueFilled(typeProperties?.[property.name], property.type)
  ) ?? null

type DiagramLike = Pick<
  EditorDiagram,
  'id' | 'name' | 'modelId' | 'diagramTypeId' | 'seriesId' | 'parsedAttrs'
> & {
  notationId?: string
  _isDeleted?: boolean
  _attrsPending?: boolean
  _savedDiagramTypeId?: string | null
}

/** Данные модели для проверки допустимых элементов; без них проверка пропускается. */
export type DiagramTypeElementContext = {
  nodes: readonly { id: string; name: string; nodeTypeId: string; _isDeleted?: boolean }[]
  links: readonly {
    id: string
    linkTypeId: string
    sourceId?: string
    targetId?: string
    _isDeleted?: boolean
  }[]
  nodeTypes: readonly { id: string; name: string }[]
  linkTypes: readonly { id: string; name: string }[]
}

export type DiagramTypeUniqueConflict = {
  conflictDiagramId: string
  conflictDiagramName: string
  values: Record<string, string>
}

/** Две диаграммы одной серии (версии одной диаграммы) друг с другом не конфликтуют. */
const isSameSeries = (a: DiagramLike, b: DiagramLike): boolean => {
  if (a.id === b.id) return true
  if (a.seriesId && b.seriesId) return a.seriesId === b.seriesId
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase()
}

/**
 * Проверка `uniqueBy` по загруженным диаграммам модели: та же модель, не удалённые,
 * другая серия (`seriesId`, иначе другой id и другое имя). Диаграммы без загруженных attrs
 * пропускаются: их значения неизвестны, такой конфликт поймает сервер (409).
 */
export const findDiagramTypeUniqueConflict = (input: {
  diagram: DiagramLike
  diagrams: readonly DiagramLike[]
  type: Pick<DiagramTypeInfo, 'id' | 'uniqueBy'>
}): DiagramTypeUniqueConflict | null => {
  const { diagram, type } = input
  if (type.uniqueBy.length === 0) return null
  if (diagram.diagramTypeId !== type.id) return null
  const values: Record<string, string> = {}
  for (const name of type.uniqueBy) {
    const text = uniqueValueText(diagram.parsedAttrs.typeProperties?.[name])
    if (!text) return null
    values[name] = text
  }
  for (const other of input.diagrams) {
    if (other._isDeleted || other._attrsPending) continue
    if (other.modelId !== diagram.modelId) continue
    if (other.diagramTypeId !== type.id) continue
    if (isSameSeries(diagram, other)) continue
    const matches = type.uniqueBy.every(
      name => uniqueValueText(other.parsedAttrs.typeProperties?.[name]) === values[name]
    )
    if (matches) {
      return { conflictDiagramId: other.id, conflictDiagramName: other.name, values }
    }
  }
  return null
}

/** Разбор тела 409 `diagram_type_unique_conflict`. */
export const parseDiagramTypeUniqueConflict = (
  details: unknown
): (DiagramTypeUniqueConflict & { diagramTypeId: string | null }) | null => {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null
  const record = details as Record<string, unknown>
  if (record.error !== 'diagram_type_unique_conflict') return null
  const values: Record<string, string> = {}
  if (record.values && typeof record.values === 'object' && !Array.isArray(record.values)) {
    for (const [key, value] of Object.entries(record.values as Record<string, unknown>)) {
      values[key] = uniqueValueText(value)
    }
  }
  return {
    diagramTypeId: typeof record.diagramTypeId === 'string' ? record.diagramTypeId : null,
    conflictDiagramId: typeof record.conflictDiagramId === 'string' ? record.conflictDiagramId : '',
    conflictDiagramName:
      typeof record.conflictDiagramName === 'string' ? record.conflictDiagramName : '',
    values,
  }
}

/** `product = P0718, environment = prod` */
export const formatUniqueValues = (values: Record<string, string>): string =>
  Object.entries(values)
    .map(([name, value]) => `${name} = ${value}`)
    .join(', ')

export type DiagramTypeSaveIssue = {
  key:
    | 'diagramTypes.validationTypeMissing'
    | 'diagramTypes.validationRequired'
    | 'diagramTypes.validationOutOfSchema'
    | 'diagramTypes.uniqueConflict'
    | 'diagramTypes.validationNotationNotAllowed'
    | 'diagramTypes.validationElementsNotAllowed'
    | 'diagramTypes.warningElementsNotAllowed'
  params: Record<string, string>
  /** Экземпляры для подсветки на холсте */
  instanceIds?: string[]
}

const isChanged = (row: { _isNew?: boolean; _isDirty?: boolean; _isDeleted?: boolean }) =>
  Boolean((row._isNew || row._isDirty) && !row._isDeleted)

/**
 * Предсохранительная проверка изменённых диаграмм: тип существует, обязательные свойства
 * заполнены, в `typeProperties` нет ключей вне схемы, `uniqueBy` не нарушен.
 * Если каталог типов не загружен (`types === null`), проверка пропускается.
 */
export const validateDiagramTypesForSave = (input: {
  diagrams: readonly (DiagramLike & { _isNew?: boolean; _isDirty?: boolean })[]
  types: readonly DiagramTypeInfo[] | null
  elements?: DiagramTypeElementContext
}): DiagramTypeSaveIssue | null => {
  if (!input.types) return null
  const typeById = new Map(input.types.map(type => [type.id, type]))
  for (const diagram of input.diagrams) {
    if (!isChanged(diagram) || diagram._attrsPending) continue
    const typeProperties = diagram.parsedAttrs.typeProperties ?? {}
    if (!diagram.diagramTypeId) {
      const keys = Object.keys(typeProperties)
      if (keys.length > 0) {
        return {
          key: 'diagramTypes.validationOutOfSchema',
          params: { diagram: diagram.name, keys: keys.join(', ') },
        }
      }
      continue
    }
    const type = typeById.get(diagram.diagramTypeId)
    if (!type) {
      return { key: 'diagramTypes.validationTypeMissing', params: { diagram: diagram.name } }
    }
    if (diagram.notationId && !isNotationAllowedForType(type, diagram.notationId)) {
      return {
        key: 'diagramTypes.validationNotationNotAllowed',
        params: { diagram: diagram.name, type: type.name },
      }
    }
    if (input.elements) {
      // Тип назначен или сменён: блокируют все лишние экземпляры, иначе только новые.
      const strict = isDiagramTypeChangedSinceSave(diagram)
      const blocking = collectDisallowedInstances({ diagram, type, ...input.elements }).filter(
        item => strict || !item.persisted
      )
      if (blocking.length > 0) {
        return {
          key: 'diagramTypes.validationElementsNotAllowed',
          params: {
            diagram: diagram.name,
            type: type.name,
            elements: formatDisallowedInstances(blocking),
          },
          instanceIds: blocking.map(item => item.instanceId),
        }
      }
    }
    const missing = findMissingRequiredTypeProperty(type, typeProperties)
    if (missing) {
      return {
        key: 'diagramTypes.validationRequired',
        params: { diagram: diagram.name, type: type.name, prop: missing.name },
      }
    }
    const schemaNames = new Set(type.customProperties.map(property => property.name))
    const extra = Object.keys(typeProperties).filter(key => !schemaNames.has(key))
    if (extra.length > 0) {
      return {
        key: 'diagramTypes.validationOutOfSchema',
        params: { diagram: diagram.name, keys: extra.join(', ') },
      }
    }
    const conflict = findDiagramTypeUniqueConflict({ diagram, diagrams: input.diagrams, type })
    if (conflict) {
      return {
        key: 'diagramTypes.uniqueConflict',
        params: {
          type: type.name,
          values: formatUniqueValues(conflict.values),
          diagram: conflict.conflictDiagramName,
        },
      }
    }
  }
  return null
}

/**
 * Предупреждения: сохранённые ранее экземпляры, которые перестали подходить под тип
 * (правка каталога), при неизменном типе диаграммы. Сохранение они не блокируют.
 */
export const collectDiagramTypeSaveWarnings = (input: {
  diagrams: readonly (DiagramLike & { _isNew?: boolean; _isDirty?: boolean })[]
  types: readonly DiagramTypeInfo[] | null
  elements: DiagramTypeElementContext
}): DiagramTypeSaveIssue[] => {
  if (!input.types) return []
  const typeById = new Map(input.types.map(type => [type.id, type]))
  const out: DiagramTypeSaveIssue[] = []
  for (const diagram of input.diagrams) {
    if (!isChanged(diagram) || diagram._attrsPending || !diagram.diagramTypeId) continue
    if (isDiagramTypeChangedSinceSave(diagram)) continue
    const type = typeById.get(diagram.diagramTypeId)
    if (!type) continue
    const stale = collectDisallowedInstances({ diagram, type, ...input.elements }).filter(
      item => item.persisted
    )
    if (stale.length === 0) continue
    out.push({
      key: 'diagramTypes.warningElementsNotAllowed',
      params: {
        diagram: diagram.name,
        type: type.name,
        elements: formatDisallowedInstances(stale),
      },
      instanceIds: stale.map(item => item.instanceId),
    })
  }
  return out
}
