import { parseEntityAttrs, type CustomProperty } from './notationAttrs'

/**
 * attrs типа диаграммы (`/diagram-types`):
 * `{ tags, customProperties, uniqueBy, notationIds, allowedNodeTypeIds, allowedLinkTypeIds }`.
 * `uniqueBy` — имена обязательных свойств, сочетание значений которых уникально в модели.
 * Списки id ограничивают нотации диаграммы и типы нод/связей на ней; пустой список снимает
 * ограничение.
 */
export type DiagramTypeAttrs = {
  tags: string[]
  customProperties: CustomProperty[]
  uniqueBy: string[]
  notationIds: string[]
  allowedNodeTypeIds: string[]
  allowedLinkTypeIds: string[]
  documentFileId?: string
}

export const DIAGRAM_TYPE_ID_LIST_KEYS = [
  'notationIds',
  'allowedNodeTypeIds',
  'allowedLinkTypeIds',
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const normalizeNames = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

export const parseDiagramTypeAttrs = (raw: string | null | undefined): DiagramTypeAttrs => {
  const entity = parseEntityAttrs(raw ?? null)
  let record: Record<string, unknown> = {}
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (isRecord(parsed)) record = parsed
    } catch {
      record = {}
    }
  }
  const result: DiagramTypeAttrs = {
    tags: entity.tags,
    customProperties: entity.customProperties,
    uniqueBy: normalizeNames(record.uniqueBy),
    notationIds: normalizeNames(record.notationIds),
    allowedNodeTypeIds: normalizeNames(record.allowedNodeTypeIds),
    allowedLinkTypeIds: normalizeNames(record.allowedLinkTypeIds),
  }
  if (entity.documentFileId) result.documentFileId = entity.documentFileId
  return result
}

/** Имена свойств, которые можно включить в `uniqueBy`: только обязательные. */
export const uniqueByCandidateNames = (customProperties: readonly CustomProperty[]): string[] =>
  customProperties
    .filter(property => property.required && property.name.trim().length > 0)
    .map(property => property.name.trim())

/**
 * Оставляет в `uniqueBy` только имена обязательных свойств схемы (сервер иначе отвечает 400).
 * Порядок сохраняется: он задаёт порядок значений в бейдже.
 */
export const normalizeUniqueBy = (
  uniqueBy: readonly string[] | undefined,
  customProperties: readonly CustomProperty[]
): string[] => {
  const allowed = new Set(uniqueByCandidateNames(customProperties))
  return normalizeNames(uniqueBy ?? []).filter(name => allowed.has(name))
}

export const serializeDiagramTypeAttrs = (attrs: {
  tags?: string[]
  customProperties?: CustomProperty[]
  uniqueBy?: string[]
  notationIds?: string[]
  allowedNodeTypeIds?: string[]
  allowedLinkTypeIds?: string[]
  documentFileId?: string
}): string => {
  const customProperties = (attrs.customProperties ?? []).map(({ _fromType, ...rest }) => rest)
  const result: Record<string, unknown> = {
    tags: attrs.tags ?? [],
    customProperties,
    uniqueBy: normalizeUniqueBy(attrs.uniqueBy, attrs.customProperties ?? []),
  }
  // Пустой список и отсутствие ключа значат одно и то же; пустые не пишем.
  for (const key of DIAGRAM_TYPE_ID_LIST_KEYS) {
    const ids = normalizeNames(attrs[key] ?? [])
    if (ids.length > 0) result[key] = ids
  }
  if (typeof attrs.documentFileId === 'string' && attrs.documentFileId.trim().length > 0) {
    result.documentFileId = attrs.documentFileId.trim()
  }
  return JSON.stringify(result)
}
