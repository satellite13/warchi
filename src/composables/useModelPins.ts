import { ref } from 'vue'
import { apiGet, apiPut } from './useApi'
import { AUTH_CLEARED_EVENT, AUTH_UPDATED_EVENT } from './authStorage'

interface PinnedModelItem {
  modelName: string
  position: number
}

interface PinnedModelsResponse {
  items: PinnedModelItem[]
}

/** Глобальный лимит закреплённых моделей (задаёт бэкенд). */
export const MAX_PINNED_MODELS = 3

/** Упорядоченный список закреплённых групп (позиция 0 — самая первая в каталоге). */
const pinnedNames = ref<string[]>([])
const isLoaded = ref(false)
const isLoading = ref(false)

const toNames = (items: PinnedModelItem[] | undefined): string[] =>
  (items ?? []).map(item => item.modelName)

const loadPinnedModels = async (): Promise<void> => {
  isLoading.value = true
  const result = await apiGet<PinnedModelsResponse>('/models/pinned')
  isLoading.value = false
  if (!result.success) return
  pinnedNames.value = toNames(result.data.items)
  isLoaded.value = true
}

const clearPins = (): void => {
  pinnedNames.value = []
  isLoaded.value = false
}

/** Полная замена набора закреплённых моделей (порядок = порядок отображения). */
const replacePinnedModels = async (names: string[]): Promise<boolean> => {
  const result = await apiPut<PinnedModelsResponse>('/models/pinned', { items: names })
  if (!result.success) return false
  pinnedNames.value = toNames(result.data.items)
  return true
}

const isPinned = (modelName: string): boolean =>
  pinnedNames.value.some(name => name.toLowerCase() === modelName.trim().toLowerCase())

/** Позиция группы в закреплённых (0 — самая первая), -1 если не закреплена. */
const pinIndex = (modelName: string): number => {
  const lower = modelName.trim().toLowerCase()
  return pinnedNames.value.findIndex(name => name.toLowerCase() === lower)
}

export type TogglePinResult = { ok: boolean; pinned: boolean; reason?: 'limit' | 'failed' }

const togglePin = async (modelName: string): Promise<TogglePinResult> => {
  if (isPinned(modelName)) {
    const next = pinnedNames.value.filter(
      name => name.toLowerCase() !== modelName.trim().toLowerCase()
    )
    const ok = await replacePinnedModels(next)
    return { ok, pinned: false, reason: ok ? undefined : 'failed' }
  }
  if (pinnedNames.value.length >= MAX_PINNED_MODELS) {
    return { ok: false, pinned: false, reason: 'limit' }
  }
  const ok = await replacePinnedModels([...pinnedNames.value, modelName.trim()])
  return { ok, pinned: ok, reason: ok ? undefined : 'failed' }
}

const AUTH_LISTENERS_FLAG = '__warchiModelPinsListenersAttached__'
type WindowWithModelPinsFlag = Window & { [AUTH_LISTENERS_FLAG]?: boolean }

if (typeof window !== 'undefined' && !(window as WindowWithModelPinsFlag)[AUTH_LISTENERS_FLAG]) {
  ;(window as WindowWithModelPinsFlag)[AUTH_LISTENERS_FLAG] = true

  window.addEventListener(AUTH_UPDATED_EVENT, () => {
    void loadPinnedModels()
  })

  window.addEventListener(AUTH_CLEARED_EVENT, () => {
    clearPins()
  })
}

export function useModelPins() {
  return {
    pinnedNames,
    isLoaded,
    isLoading,
    isPinned,
    pinIndex,
    loadPinnedModels,
    togglePin,
  }
}
