import { computed, ref } from 'vue'
import { apiDelete, apiGet, apiPut } from './useApi'
import { AUTH_CLEARED_EVENT, AUTH_UPDATED_EVENT } from './authStorage'

interface FavoriteModelNamesResponse {
  names: string[]
}

const favoriteNames = ref<Set<string>>(new Set())
const isLoaded = ref(false)
const isLoading = ref(false)

const loadFavoriteNames = async (): Promise<void> => {
  isLoading.value = true
  const result = await apiGet<FavoriteModelNamesResponse>('/users/me/favorite-model-names')
  isLoading.value = false
  if (!result.success) return
  favoriteNames.value = new Set(result.data.names ?? [])
  isLoaded.value = true
}

const clearFavorites = (): void => {
  favoriteNames.value = new Set()
  isLoaded.value = false
}

const AUTH_LISTENERS_FLAG = '__warchiModelFavoritesListenersAttached__'
type WindowWithModelFavoritesFlag = Window & { [AUTH_LISTENERS_FLAG]?: boolean }

if (
  typeof window !== 'undefined' &&
  !(window as WindowWithModelFavoritesFlag)[AUTH_LISTENERS_FLAG]
) {
  ;(window as WindowWithModelFavoritesFlag)[AUTH_LISTENERS_FLAG] = true

  window.addEventListener(AUTH_UPDATED_EVENT, () => {
    void loadFavoriteNames()
  })

  window.addEventListener(AUTH_CLEARED_EVENT, () => {
    clearFavorites()
  })
}

export function useModelFavorites() {
  const isFavorite = (modelName: string): boolean => favoriteNames.value.has(modelName)

  const favoriteCount = computed(() => favoriteNames.value.size)

  const loadFavorites = async (): Promise<void> => {
    await loadFavoriteNames()
  }

  /**
   * Optimistic toggle by catalog group name; API call uses a version id of that group.
   */
  const toggleFavorite = async (modelId: string, modelName: string): Promise<boolean> => {
    const wasFavorite = favoriteNames.value.has(modelName)
    const next = new Set(favoriteNames.value)
    if (wasFavorite) {
      next.delete(modelName)
    } else {
      next.add(modelName)
    }
    favoriteNames.value = next

    const result = wasFavorite
      ? await apiDelete<void>(`/models/${encodeURIComponent(modelId)}/favorite`)
      : await apiPut<void>(`/models/${encodeURIComponent(modelId)}/favorite`, {})

    if (!result.success) {
      const rollback = new Set(favoriteNames.value)
      if (wasFavorite) {
        rollback.add(modelName)
      } else {
        rollback.delete(modelName)
      }
      favoriteNames.value = rollback
      return false
    }
    return true
  }

  return {
    favoriteNames,
    isLoaded,
    isLoading,
    favoriteCount,
    isFavorite,
    loadFavorites,
    toggleFavorite,
  }
}
