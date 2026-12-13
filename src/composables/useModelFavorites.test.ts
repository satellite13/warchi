import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockApiGet = vi.fn()
const mockApiPut = vi.fn()
const mockApiDelete = vi.fn()

vi.mock('@/composables/useApi', () => ({
  apiGet: (...args: unknown[]) => mockApiGet(...args),
  apiPut: (...args: unknown[]) => mockApiPut(...args),
  apiDelete: (...args: unknown[]) => mockApiDelete(...args),
}))

import { useModelFavorites } from '@/composables/useModelFavorites'

describe('useModelFavorites', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    mockApiGet.mockResolvedValue({ success: true, data: { names: ['Alpha', 'Beta'] } })
    mockApiPut.mockResolvedValue({ success: true, data: null })
    mockApiDelete.mockResolvedValue({ success: true, data: null })
    const { loadFavorites, favoriteNames } = useModelFavorites()
    favoriteNames.value = new Set()
    await loadFavorites()
  })

  it('loads favorite names from the API', async () => {
    const { favoriteNames, isLoaded, isFavorite } = useModelFavorites()

    expect(mockApiGet).toHaveBeenCalledWith('/users/me/favorite-model-names')
    expect(isLoaded.value).toBe(true)
    expect(favoriteNames.value.has('Alpha')).toBe(true)
    expect(favoriteNames.value.has('Beta')).toBe(true)
    expect(isFavorite('Alpha')).toBe(true)
    expect(isFavorite('missing')).toBe(false)
  })

  it('toggleFavorite adds a name via model id', async () => {
    const { favoriteNames, toggleFavorite, isFavorite } = useModelFavorites()
    expect(isFavorite('Gamma')).toBe(false)

    const result = await toggleFavorite('m-gamma', 'Gamma')

    expect(result).toBe(true)
    expect(mockApiPut).toHaveBeenCalledWith('/models/m-gamma/favorite', {})
    expect(favoriteNames.value.has('Gamma')).toBe(true)
  })

  it('toggleFavorite removes an existing favorite', async () => {
    const { favoriteNames, toggleFavorite, isFavorite } = useModelFavorites()
    expect(isFavorite('Alpha')).toBe(true)

    const result = await toggleFavorite('m-alpha', 'Alpha')

    expect(result).toBe(true)
    expect(mockApiDelete).toHaveBeenCalledWith('/models/m-alpha/favorite')
    expect(favoriteNames.value.has('Alpha')).toBe(false)
  })

  it('rolls back the local set when the API call fails', async () => {
    const { favoriteNames, toggleFavorite, isFavorite } = useModelFavorites()
    mockApiPut.mockResolvedValue({
      success: false,
      error: { status: 403, message: 'Access denied' },
    })

    const result = await toggleFavorite('m-gamma', 'Gamma')

    expect(result).toBe(false)
    expect(favoriteNames.value.has('Gamma')).toBe(false)
    expect(isFavorite('Gamma')).toBe(false)
  })

  it('rolls back removal when the API call fails', async () => {
    const { favoriteNames, toggleFavorite } = useModelFavorites()
    mockApiDelete.mockResolvedValue({
      success: false,
      error: { status: 403, message: 'Access denied' },
    })

    const result = await toggleFavorite('m-alpha', 'Alpha')

    expect(result).toBe(false)
    expect(favoriteNames.value.has('Alpha')).toBe(true)
  })
})
