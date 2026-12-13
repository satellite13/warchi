import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelSearchHit, ModelSearchResponse } from '@/types/api'
import { searchModelNodes } from './modelScopedApi'
import { folderSearchBreadcrumb, useFolderSearch } from './useFolderSearch'

vi.mock('./modelScopedApi', () => ({
  searchModelNodes: vi.fn(),
}))

const hit = (partial: Partial<ModelSearchHit> & Pick<ModelSearchHit, 'id'>): ModelSearchHit => ({
  kind: 'node',
  name: partial.name ?? partial.id,
  typeName: partial.typeName ?? 'Directory',
  nodeTypeId: partial.nodeTypeId ?? 'nt-directory',
  parentId: partial.parentId ?? null,
  pathNames: partial.pathNames ?? [partial.name ?? partial.id],
  ...partial,
})

const searchResponse = (hits: ModelSearchHit[]): ModelSearchResponse => ({
  modelId: 'model-1',
  q: 'views',
  limit: 50,
  totalEstimate: hits.length,
  hits,
})

describe('folderSearchBreadcrumb', () => {
  it('shows parent path nearest-first and omits the hit name', () => {
    expect(folderSearchBreadcrumb(['Views', 'Apps', 'Billing'])).toBe('Apps / Views')
    expect(folderSearchBreadcrumb(['Views'])).toBeNull()
    expect(folderSearchBreadcrumb(null)).toBeNull()
  })
})

describe('useFolderSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('searches the model and keeps only Directory node hits', async () => {
    vi.mocked(searchModelNodes).mockResolvedValue({
      success: true,
      data: searchResponse([
        hit({ id: 'folder-1', name: 'Views', typeName: 'Directory', pathNames: ['Views'] }),
        hit({
          id: 'app-1',
          name: 'App Views',
          typeName: 'Application',
          pathNames: ['Apps', 'App Views'],
        }),
        hit({
          id: 'folder-2',
          name: 'Strategy',
          typeName: 'directory',
          pathNames: ['Views', 'Strategy'],
        }),
        { kind: 'diagram', id: 'diag-1', name: 'Views diagram' },
      ]),
    })

    const modelId = ref('model-1')
    const scope = effectScope()
    const search = scope.run(() => useFolderSearch(modelId))!

    search.query.value = 'views'
    await vi.advanceTimersByTimeAsync(200)
    await nextTick()

    expect(searchModelNodes).toHaveBeenCalledWith(
      'model-1',
      'views',
      expect.objectContaining({ kinds: ['nodes'], limit: 50 })
    )
    expect(search.hits.value.map(row => row.id)).toEqual(['folder-1', 'folder-2'])
    expect(search.hits.value[1]?.breadcrumb).toBe('Views')
    expect(search.loading.value).toBe(false)

    scope.stop()
  })

  it('clears hits when the query is emptied and cancels an in-flight request', async () => {
    const deferred = (() => {
      let resolve!: (value: Awaited<ReturnType<typeof searchModelNodes>>) => void
      const promise = new Promise<Awaited<ReturnType<typeof searchModelNodes>>>(done => {
        resolve = done
      })
      return { promise, resolve }
    })()
    vi.mocked(searchModelNodes).mockReturnValueOnce(deferred.promise)

    const modelId = ref('model-1')
    const scope = effectScope()
    const search = scope.run(() => useFolderSearch(modelId))!

    search.query.value = 'views'
    await vi.advanceTimersByTimeAsync(200)
    expect(search.loading.value).toBe(true)

    search.query.value = ''
    await nextTick()
    deferred.resolve({
      success: true,
      data: searchResponse([hit({ id: 'folder-1', name: 'Views' })]),
    })
    await nextTick()

    expect(search.hits.value).toEqual([])
    expect(search.loading.value).toBe(false)

    scope.stop()
  })

  it('resets query and hits when the model id changes', async () => {
    vi.mocked(searchModelNodes).mockResolvedValue({
      success: true,
      data: searchResponse([hit({ id: 'folder-1', name: 'Views' })]),
    })

    const modelId = ref('model-1')
    const scope = effectScope()
    const search = scope.run(() => useFolderSearch(modelId))!

    search.query.value = 'views'
    await vi.advanceTimersByTimeAsync(200)
    await nextTick()
    expect(search.hits.value).toHaveLength(1)

    modelId.value = 'model-2'
    await nextTick()

    expect(search.query.value).toBe('')
    expect(search.hits.value).toEqual([])
    expect(searchModelNodes).toHaveBeenCalledTimes(1)

    scope.stop()
  })
})
