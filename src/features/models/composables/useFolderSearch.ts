import { onScopeDispose, ref, watch, type Ref } from 'vue'
import type { ModelSearchHit } from '@/types/api'
import { searchModelNodes } from './modelScopedApi'

export type FolderSearchHit = {
  id: string
  name: string
  parentId?: string | null
  pathNames: string[] | null
  breadcrumb: string | null
}

const SEARCH_DEBOUNCE_MS = 200
const SEARCH_LIMIT = 50

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : 'Не удалось выполнить поиск.'

export function folderSearchBreadcrumb(pathNames: string[] | null | undefined): string | null {
  if (!pathNames || pathNames.length <= 1) return null
  // Same order as the model tree search: nearest parent first, root last.
  return pathNames.slice(0, -1).reverse().join(' / ')
}

const isDirectoryHit = (hit: ModelSearchHit): boolean =>
  hit.kind === 'node' && (hit.typeName ?? '').trim().toLowerCase() === 'directory'

const toFolderHit = (hit: ModelSearchHit): FolderSearchHit => ({
  id: hit.id,
  name: (hit.name ?? '').trim() || hit.id,
  parentId: hit.parentId ?? null,
  pathNames: hit.pathNames ?? null,
  breadcrumb: folderSearchBreadcrumb(hit.pathNames),
})

export function useFolderSearch(modelId: Ref<string>) {
  const query = ref('')
  const hits = ref<FolderSearchHit[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | null = null
  let controller: AbortController | null = null
  let sequence = 0
  let lastModelId = modelId.value

  const cancelSearch = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    controller?.abort()
    controller = null
    sequence += 1
    loading.value = false
  }

  const runSearch = async (): Promise<void> => {
    const q = query.value.trim()
    const currentModelId = modelId.value
    if (!q || !currentModelId) {
      hits.value = []
      error.value = null
      loading.value = false
      return
    }

    controller?.abort()
    const requestController = new AbortController()
    controller = requestController
    const requestSequence = ++sequence
    loading.value = true
    error.value = null
    try {
      const result = await searchModelNodes(currentModelId, q, {
        limit: SEARCH_LIMIT,
        kinds: ['nodes'],
        signal: requestController.signal,
      })
      if (
        requestController.signal.aborted ||
        requestSequence !== sequence ||
        modelId.value !== currentModelId ||
        query.value.trim() !== q
      ) {
        return
      }
      if (!result.success) {
        error.value = result.error.message
        hits.value = []
        return
      }
      hits.value = result.data.hits.filter(isDirectoryHit).map(toFolderHit)
    } catch (cause) {
      if (!requestController.signal.aborted && requestSequence === sequence) {
        error.value = errorMessage(cause)
        hits.value = []
      }
    } finally {
      if (requestSequence === sequence) {
        loading.value = false
        if (controller === requestController) controller = null
      }
    }
  }

  const retry = (): Promise<void> => runSearch()

  watch(modelId, nextModelId => {
    if (nextModelId === lastModelId) return
    lastModelId = nextModelId
    cancelSearch()
    query.value = ''
    hits.value = []
    error.value = null
  })

  watch(query, () => {
    cancelSearch()
    error.value = null
    hits.value = []
    const q = query.value.trim()
    if (!q || !modelId.value) return
    timer = setTimeout(() => {
      timer = null
      void runSearch()
    }, SEARCH_DEBOUNCE_MS)
  })

  onScopeDispose(() => {
    cancelSearch()
  })

  return {
    query,
    hits,
    loading,
    error,
    retry,
  }
}
