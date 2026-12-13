import { describe, expect, it } from 'vitest'
import type { CustomProperty } from './notationAttrs'
import {
  normalizeUniqueBy,
  parseDiagramTypeAttrs,
  serializeDiagramTypeAttrs,
  uniqueByCandidateNames,
} from './diagramTypeAttrs'

const prop = (name: string, required: boolean): CustomProperty => ({
  id: name,
  name,
  type: 'string',
  required,
  min: null,
  max: null,
})

describe('diagramTypeAttrs', () => {
  it('разбирает customProperties и uniqueBy', () => {
    const attrs = parseDiagramTypeAttrs(
      JSON.stringify({
        tags: ['t'],
        customProperties: [prop('product', true), prop('environment', true)],
        uniqueBy: ['product', 'environment', 'product', 3],
      })
    )
    expect(attrs.tags).toEqual(['t'])
    expect(attrs.customProperties.map(p => p.name)).toEqual(['product', 'environment'])
    expect(attrs.uniqueBy).toEqual(['product', 'environment'])
  })

  it('uniqueBy допускает только обязательные свойства', () => {
    const props = [prop('product', true), prop('note', false)]
    expect(uniqueByCandidateNames(props)).toEqual(['product'])
    expect(normalizeUniqueBy(['note', 'product', 'gone'], props)).toEqual(['product'])
  })

  it('сериализует без внутренних флагов и с отфильтрованным uniqueBy', () => {
    const raw = serializeDiagramTypeAttrs({
      customProperties: [{ ...prop('product', true), _fromType: true }, prop('note', false)],
      uniqueBy: ['product', 'note'],
    })
    const parsed = JSON.parse(raw)
    expect(parsed.uniqueBy).toEqual(['product'])
    expect(parsed.tags).toEqual([])
    expect(parsed.customProperties[0]._fromType).toBeUndefined()
  })

  it('битый JSON даёт пустые attrs', () => {
    expect(parseDiagramTypeAttrs('{')).toEqual({
      tags: [],
      customProperties: [],
      uniqueBy: [],
      notationIds: [],
      allowedNodeTypeIds: [],
      allowedLinkTypeIds: [],
    })
  })

  it('разбирает и сериализует ограничения; пустые списки не пишутся', () => {
    const attrs = parseDiagramTypeAttrs(
      JSON.stringify({
        notationIds: ['n1', 'n1', ''],
        allowedNodeTypeIds: ['nt1'],
        allowedLinkTypeIds: 'bad',
      })
    )
    expect(attrs.notationIds).toEqual(['n1'])
    expect(attrs.allowedNodeTypeIds).toEqual(['nt1'])
    expect(attrs.allowedLinkTypeIds).toEqual([])
    const back = JSON.parse(serializeDiagramTypeAttrs(attrs))
    expect(back.notationIds).toEqual(['n1'])
    expect(back.allowedNodeTypeIds).toEqual(['nt1'])
    expect('allowedLinkTypeIds' in back).toBe(false)
  })
})
