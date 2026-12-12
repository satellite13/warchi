import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { apiDelete, apiGet, apiPost, apiPut } from '@/composables/useApi'
import { useTypeEditor, type TypeItem } from './useTypeEditor'

vi.mock('vue-i18n', async importOriginal => {
  const actual = await importOriginal<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) => {
        if (!params) return key
        return Object.entries(params).reduce(
          (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
          key
        )
      },
    }),
  }
})

vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({
    currentUser: { value: { id: 'owner-1', email: 'owner@test.local' } },
  }),
}))

vi.mock('@/composables/useApi', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
}))

vi.mock('@/api/queryHelpers', () => ({
  listParams: vi.fn(() => new URLSearchParams({ size: '1000' })),
  pagedListParams: vi.fn((page = 0, size = 2000) => {
    const params = new URLSearchParams()
    params.set('page', String(page))
    params.set('size', String(size))
    return params
  }),
  PAGE_SIZE_NOTATION: 2000,
}))

vi.mock('@/api/fetchAllPages', async () => {
  const { apiGet } = await import('@/composables/useApi')
  return {
    fetchAllPages: vi.fn(async (path: string) => {
      const result = await apiGet<{ content?: unknown[] }>(`${path}?page=0&size=2000`)
      if (!result.success) throw new Error('fetch failed')
      return result.data.content ?? []
    }),
  }
})

vi.mock('@/utils/resolveOwnerNames', () => ({
  normalizeOwnerId: (id: string | null | undefined) => (id ?? '').trim().toLowerCase(),
  resolveOwnerDisplayNames: vi.fn(async () => new Map([['owner-1', 'Owner']])),
  resolveOwnerLabel: vi.fn(() => 'Owner'),
}))

const ok = <T>(data: T) => ({ success: true as const, data })
const page = <T>(content: T[]) => ({ content })

function existingType(overrides: Partial<TypeItem> = {}): TypeItem {
  return {
    id: 'type-1',
    name: 'Type',
    ownerId: 'owner-1',
    kind: 'node',
    parsedAttrs: {},
    ...overrides,
  }
}

describe('useTypeEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(apiGet).mockResolvedValue(ok(page([])))
  })

  it('addType creates a new selected item and marks the editor dirty', () => {
    const editor = effectScope().run(() => useTypeEditor())!

    editor.addType('node')

    expect(editor.nodeTypes.value).toHaveLength(1)
    expect(editor.selectedType.value).toMatchObject({ _isNew: true, kind: 'node' })
    expect(editor.isDirty.value).toBe(true)
  })

  it('markTypeDirty marks existing types dirty without snapshot comparison', () => {
    const editor = effectScope().run(() => useTypeEditor())!
    editor.nodeTypes.value = [existingType()]

    editor.selectType('type-1')
    expect(editor.isDirty.value).toBe(false)

    editor.selectedType.value!.name = 'Renamed'
    expect(editor.isDirty.value).toBe(false)

    editor.markTypeDirty(editor.selectedType.value!)
    expect(editor.selectedType.value?._isDirty).toBe(true)
    expect(editor.isDirty.value).toBe(true)
  })

  it('addCustomProperty and removeCustomProperty mark existing types dirty', () => {
    const editor = effectScope().run(() => useTypeEditor())!
    const item = existingType({ parsedAttrs: { customProperties: [] } })
    editor.nodeTypes.value = [item]
    editor.selectType('type-1')

    editor.addCustomProperty(item)

    expect(item.parsedAttrs.customProperties).toHaveLength(1)
    expect(item._isDirty).toBe(true)
    expect(editor.isDirty.value).toBe(true)

    item._isDirty = false
    const propertyId = item.parsedAttrs.customProperties![0]!.id
    editor.removeCustomProperty(item, propertyId)

    expect(item.parsedAttrs.customProperties).toEqual([])
    expect(item._isDirty).toBe(true)
  })

  it('saveType posts new node types and replaces the local item', async () => {
    const editor = effectScope().run(() => useTypeEditor())!
    editor.addType('node')
    const item = editor.selectedType.value!
    item.name = 'Created'
    vi.mocked(apiPost).mockResolvedValue(
      ok({ id: 'type-real', name: 'Created', ownerId: 'owner-1', attrs: '{"width":120}' })
    )

    await expect(editor.saveType(item)).resolves.toBe(true)

    expect(apiPost).toHaveBeenCalledWith('/node-types', {
      name: 'Created',
      ownerId: 'owner-1',
      attrs: '{}',
    })
    expect(editor.selectedTypeId.value).toBe('type-real')
    expect(editor.nodeTypes.value[0]?.id).toBe('type-real')
    expect('_isNew' in editor.nodeTypes.value[0]!).toBe(false)
    expect(editor.nodeTypes.value[0]?._isDirty).toBeUndefined()
    expect(editor.saveSuccess.value).toBe(true)
  })

  it('saveType clears dirty flags after successful updates', async () => {
    const editor = effectScope().run(() => useTypeEditor())!
    const item = existingType({ name: 'Renamed', _isDirty: true })
    editor.nodeTypes.value = [item]
    editor.selectType('type-1')
    vi.mocked(apiPut).mockResolvedValue(
      ok({ id: 'type-1', name: 'Renamed', ownerId: 'owner-1', attrs: '{}' })
    )

    await expect(editor.saveType(item)).resolves.toBe(true)

    expect(apiPut).toHaveBeenCalledWith('/node-types/type-1', {
      name: 'Renamed',
      attrs: '{}',
    })
    expect(editor.nodeTypes.value[0]?._isDirty).toBeUndefined()
    expect(editor.nodeTypes.value[0]?._isNew).toBeUndefined()
    expect(editor.isDirty.value).toBe(false)
  })

  it('deleteType calls the API and removes existing types', async () => {
    const editor = effectScope().run(() => useTypeEditor())!
    const item = existingType()
    editor.nodeTypes.value = [item]
    vi.mocked(apiDelete).mockResolvedValue(ok(undefined))

    await expect(editor.deleteType(item)).resolves.toBe(true)

    expect(apiDelete).toHaveBeenCalledWith('/node-types/type-1')
    expect(editor.nodeTypes.value).toEqual([])
  })

  it('loadUsages fetches notations and matching elements', async () => {
    const editor = effectScope().run(() => useTypeEditor())!
    const item = existingType()
    vi.mocked(apiGet)
      .mockResolvedValueOnce(
        ok(page([{ id: 'notation-1', name: 'Notation', version: '1.0.0', ownerId: 'owner-1' }]))
      )
      .mockResolvedValueOnce(
        ok(
          page([
            {
              id: 'component-1',
              name: 'Component',
              version: '1.0.0',
              notationId: 'notation-1',
              ownerId: 'owner-1',
              nodeTypeId: 'type-1',
              attrs: '{"paletteMaterialIcon":"hub"}',
            },
          ])
        )
      )

    await editor.loadUsages(item)

    expect(apiGet).toHaveBeenCalledWith('/notations?page=0&size=2000')
    expect(apiGet).toHaveBeenCalledWith('/components?page=0&size=2000')
    expect(editor.typeUsages.value).toEqual([
      {
        notationId: 'notation-1',
        notationName: 'Notation (1.0.0)',
        notationIcon: undefined,
        elements: [{ id: 'component-1', name: 'Component', version: '1.0.0', icon: 'hub' }],
      },
    ])
  })

  it('loadUsages ignores components from soft-deleted or invisible notations', async () => {
    const editor = effectScope().run(() => useTypeEditor())!
    const item = existingType()
    vi.mocked(apiGet)
      // Active notations list does not include the deleted notation.
      .mockResolvedValueOnce(ok(page([])))
      .mockResolvedValueOnce(
        ok(
          page([
            {
              id: 'component-1',
              name: 'Orphan',
              version: '1.0.0',
              notationId: 'deleted-notation',
              ownerId: 'owner-1',
              nodeTypeId: 'type-1',
              attrs: null,
            },
          ])
        )
      )

    await editor.loadUsages(item)

    expect(editor.typeUsages.value).toEqual([])
  })

  describe('типы диаграмм', () => {
    const requiredProp = (name: string, required = true) => ({
      id: `p-${name}`,
      name,
      type: 'string' as const,
      required,
      min: null,
      max: null,
    })

    it('loadAll загружает /diagram-types в отдельную группу', async () => {
      vi.mocked(apiGet).mockImplementation(async (path: string) => {
        if (path.startsWith('/diagram-types')) {
          return ok(
            page([
              {
                id: 'dt-1',
                name: 'Deployment',
                ownerId: 'owner-1',
                attrs: JSON.stringify({
                  customProperties: [requiredProp('product')],
                  uniqueBy: ['product'],
                }),
              },
            ])
          )
        }
        return ok(page([]))
      })
      const editor = effectScope().run(() => useTypeEditor())!

      await editor.loadAll()

      expect(editor.diagramTypes.value).toHaveLength(1)
      expect(editor.diagramTypes.value[0]).toMatchObject({
        kind: 'diagram',
        parsedAttrs: { uniqueBy: ['product'] },
      })
      expect(editor.nodeTypes.value).toEqual([])
    })

    it('loadAll не ломается, если /diagram-types недоступен', async () => {
      vi.mocked(apiGet).mockImplementation(async (path: string) =>
        path.startsWith('/diagram-types')
          ? { success: false as const, error: { status: 404, message: 'Not found' } }
          : ok(page([{ id: 'nt', name: 'Node', ownerId: 'owner-1', attrs: null }]))
      )
      const editor = effectScope().run(() => useTypeEditor())!

      await editor.loadAll()

      expect(editor.diagramTypes.value).toEqual([])
      expect(editor.nodeTypes.value).toHaveLength(1)
    })

    it('saveType создаёт тип диаграммы через /diagram-types с uniqueBy', async () => {
      const editor = effectScope().run(() => useTypeEditor())!
      editor.addType('diagram')
      const item = editor.selectedType.value!
      expect(item.kind).toBe('diagram')
      item.name = 'Deployment'
      item.parsedAttrs.customProperties = [requiredProp('product'), requiredProp('note', false)]
      editor.setUniqueBy(item, ['product', 'note'])
      expect(item.parsedAttrs.uniqueBy).toEqual(['product'])
      vi.mocked(apiPost).mockResolvedValue(
        ok({ id: 'dt-real', name: 'Deployment', ownerId: 'owner-1', attrs: '{}' })
      )

      await expect(editor.saveType(item)).resolves.toBe(true)

      const [path, body] = vi.mocked(apiPost).mock.calls[0]!
      expect(path).toBe('/diagram-types')
      const attrs = JSON.parse((body as { attrs: string }).attrs)
      expect(attrs.uniqueBy).toEqual(['product'])
      expect(attrs.tags).toEqual([])
      expect(attrs.customProperties.map((p: { name: string }) => p.name)).toEqual([
        'product',
        'note',
      ])
      expect(editor.diagramTypes.value[0]?.id).toBe('dt-real')
    })

    it('удаление свойства убирает его из uniqueBy, update и delete идут в /diagram-types', async () => {
      const editor = effectScope().run(() => useTypeEditor())!
      const item = existingType({
        id: 'dt-1',
        kind: 'diagram',
        parsedAttrs: {
          customProperties: [requiredProp('product'), requiredProp('environment')],
          uniqueBy: ['product', 'environment'],
        },
      })
      editor.diagramTypes.value = [item]
      editor.selectType('dt-1')

      editor.removeCustomProperty(item, 'p-environment')
      expect(item.parsedAttrs.uniqueBy).toEqual(['product'])
      expect(item._isDirty).toBe(true)

      vi.mocked(apiPut).mockResolvedValue(
        ok({ id: 'dt-1', name: 'Type', ownerId: 'owner-1', attrs: '{}' })
      )
      await editor.saveType(item)
      expect(vi.mocked(apiPut).mock.calls[0]![0]).toBe('/diagram-types/dt-1')

      vi.mocked(apiDelete).mockResolvedValue(ok(undefined))
      await editor.deleteType(editor.diagramTypes.value[0]!)
      expect(apiDelete).toHaveBeenCalledWith('/diagram-types/dt-1')
      expect(editor.diagramTypes.value).toEqual([])
    })

    it('ограничения нотаций и типов элементов уходят в attrs типа диаграммы', async () => {
      const editor = effectScope().run(() => useTypeEditor())!
      const item = existingType({
        id: 'dt-1',
        kind: 'diagram',
        parsedAttrs: { customProperties: [] },
      })
      editor.diagramTypes.value = [item]

      editor.setDiagramTypeIdList(item, 'notationIds', ['n1', 'n1'])
      editor.setDiagramTypeIdList(item, 'allowedNodeTypeIds', ['nt-node'])
      expect(item._isDirty).toBe(true)

      vi.mocked(apiPut).mockResolvedValue(
        ok({ id: 'dt-1', name: 'Type', ownerId: 'owner-1', attrs: '{}' })
      )
      await editor.saveType(item)
      const attrs = JSON.parse((vi.mocked(apiPut).mock.calls[0]![1] as { attrs: string }).attrs)
      expect(attrs.notationIds).toEqual(['n1'])
      expect(attrs.allowedNodeTypeIds).toEqual(['nt-node'])
      expect('allowedLinkTypeIds' in attrs).toBe(false)
    })

    it('loadUsages для типа диаграммы ничего не запрашивает', async () => {
      const editor = effectScope().run(() => useTypeEditor())!
      await editor.loadUsages(existingType({ kind: 'diagram' }))
      expect(apiGet).not.toHaveBeenCalled()
      expect(editor.typeUsages.value).toEqual([])
    })
  })
})
