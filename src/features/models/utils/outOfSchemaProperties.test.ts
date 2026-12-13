import { describe, expect, it } from 'vitest'
import { KNOWN_NODE_ATTR_KEYS, parseNodeAttrs } from '../modelAttrs'
import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import {
  collectOutOfSchemaProperties,
  formatOutOfSchemaValue,
  removeOutOfSchemaProperty,
} from './outOfSchemaProperties'

const prop = (name: string): CustomProperty => ({
  id: name,
  name,
  type: 'string',
  required: false,
  min: null,
  max: null,
})

describe('outOfSchemaProperties', () => {
  it('находит ключи typeProperties вне схемы типа (случай P0718)', () => {
    const attrs = parseNodeAttrs(
      JSON.stringify({
        typeProperties: {
          owner: 'team',
          'nfr.cpu_request': 5,
          'nfr.memory_request': 61,
          Critical: true,
          BarrierType: 'A',
          autoCreated: true,
        },
        deploymentUnit: { productId: 'P0718' },
        mcpExtra: { a: [1, 2] },
      })
    )
    const result = collectOutOfSchemaProperties({
      attrs,
      knownKeys: KNOWN_NODE_ATTR_KEYS,
      schema: [prop('owner')],
    })
    expect(result.map(item => `${item.scope}:${item.key}=${item.display}`)).toEqual([
      'typeProperties:nfr.cpu_request=5',
      'typeProperties:nfr.memory_request=61',
      'typeProperties:Critical=true',
      'typeProperties:BarrierType=A',
      'attrs:mcpExtra={"a":[1,2]}',
    ])
  })

  it('при неизвестной схеме (тип не найден) typeProperties не проверяет', () => {
    const attrs = parseNodeAttrs(JSON.stringify({ typeProperties: { x: 1 } }))
    expect(
      collectOutOfSchemaProperties({ attrs, knownKeys: KNOWN_NODE_ATTR_KEYS, schema: null })
    ).toEqual([])
  })

  it('пустая схема делает все ключи typeProperties лишними', () => {
    const result = collectOutOfSchemaProperties({
      attrs: { typeProperties: { a: 1 } },
      knownKeys: new Set(['typeProperties']),
      schema: [],
    })
    expect(result).toHaveLength(1)
  })

  it('удаляет ключ на месте и сообщает, был ли он', () => {
    const attrs: Record<string, unknown> = { typeProperties: { a: 1, b: 2 }, extra: 'x' }
    expect(removeOutOfSchemaProperty(attrs, { scope: 'typeProperties', key: 'a' })).toBe(true)
    expect(removeOutOfSchemaProperty(attrs, { scope: 'attrs', key: 'extra' })).toBe(true)
    expect(removeOutOfSchemaProperty(attrs, { scope: 'attrs', key: 'missing' })).toBe(false)
    expect(attrs).toEqual({ typeProperties: { b: 2 } })
  })

  it('форматирует значения компактно', () => {
    expect(formatOutOfSchemaValue(null)).toBe('null')
    expect(formatOutOfSchemaValue({ a: 1 })).toBe('{"a":1}')
    expect(formatOutOfSchemaValue('s')).toBe('s')
  })
})
