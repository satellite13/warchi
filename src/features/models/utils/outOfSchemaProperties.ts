import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import { isHiddenSystemProperty } from '@/domain/attrs/hiddenSystemProperties'

/**
 * Свойство вне схемы:
 * - `typeProperties` — ключ `attrs.typeProperties`, которого нет в `customProperties` типа;
 * - `attrs` — неизвестный ключ верхнего уровня attrs.
 */
export type OutOfSchemaProperty = {
  scope: 'typeProperties' | 'attrs'
  key: string
  value: unknown
  /** Значение для показа: скаляр как есть, остальное компактным JSON */
  display: string
}

export const formatOutOfSchemaValue = (value: unknown): string => {
  if (value === null) return 'null'
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/**
 * Собирает свойства вне схемы.
 * `schema === null` значит, что схема типа неизвестна (тип не найден в каталоге): тогда
 * `typeProperties` не проверяются, чтобы не показать все значения как лишние.
 * `schema === []` — у сущности нет типа или у типа нет свойств: все ключи лишние.
 * Скрытые системные маркеры (`autoCreated`, `group`, ...) не показываются никогда.
 */
export const collectOutOfSchemaProperties = (input: {
  attrs: object
  knownKeys: ReadonlySet<string>
  schema: readonly CustomProperty[] | null
}): OutOfSchemaProperty[] => {
  const attrs = input.attrs as Record<string, unknown>
  const out: OutOfSchemaProperty[] = []
  if (input.schema) {
    const names = new Set(input.schema.map(property => property.name))
    const typeProperties = attrs.typeProperties
    if (typeProperties && typeof typeProperties === 'object' && !Array.isArray(typeProperties)) {
      for (const [key, value] of Object.entries(typeProperties as Record<string, unknown>)) {
        if (names.has(key) || isHiddenSystemProperty(key)) continue
        out.push({ scope: 'typeProperties', key, value, display: formatOutOfSchemaValue(value) })
      }
    }
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (input.knownKeys.has(key) || value === undefined) continue
    out.push({ scope: 'attrs', key, value, display: formatOutOfSchemaValue(value) })
  }
  return out
}

/** Удаляет свойство вне схемы из attrs на месте. Возвращает true, если ключ был. */
export const removeOutOfSchemaProperty = (
  attrs: object,
  property: Pick<OutOfSchemaProperty, 'scope' | 'key'>
): boolean => {
  const record = attrs as Record<string, unknown>
  if (property.scope === 'attrs') {
    if (!Object.prototype.hasOwnProperty.call(record, property.key)) return false
    delete record[property.key]
    return true
  }
  const typeProperties = record.typeProperties
  if (!typeProperties || typeof typeProperties !== 'object' || Array.isArray(typeProperties)) {
    return false
  }
  const map = typeProperties as Record<string, unknown>
  if (!Object.prototype.hasOwnProperty.call(map, property.key)) return false
  delete map[property.key]
  return true
}
