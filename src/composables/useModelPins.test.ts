import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockApiGet = vi.fn()
const mockApiPut = vi.fn()

vi.mock('@/composables/useApi', () => ({
  apiGet: (...args: unknown[]) => mockApiGet(...args),
  apiPut: (...args: unknown[]) => mockApiPut(...args),
}))

import { MAX_PINNED_MODELS, useModelPins } from '@/composables/useModelPins'

const pinnedResponse = (names: string[]) => ({
  items: names.map((modelName, position) => ({ modelName, position })),
})

describe('useModelPins', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    mockApiGet.mockResolvedValue({ success: true, data: pinnedResponse(['Alpha', 'Beta']) })
    mockApiPut.mockResolvedValue({ success: true, data: pinnedResponse([]) })
    const { pinnedNames } = useModelPins()
    pinnedNames.value = []
    const { loadPinnedModels } = useModelPins()
    await loadPinnedModels()
  })

  it('loads pinned names in order from the API', async () => {
    const { pinnedNames, isLoaded, isPinned, pinIndex } = useModelPins()

    expect(mockApiGet).toHaveBeenCalledWith('/models/pinned')
    expect(isLoaded.value).toBe(true)
    expect(pinnedNames.value).toEqual(['Alpha', 'Beta'])
    expect(isPinned('Alpha')).toBe(true)
    expect(isPinned('alpha')).toBe(true) // регистр не важен
    expect(pinIndex('Beta')).toBe(1)
    expect(pinIndex('Gamma')).toBe(-1)
  })

  it('togglePin appends to the end and keeps the server order', async () => {
    mockApiPut.mockResolvedValue({
      success: true,
      data: pinnedResponse(['Alpha', 'Beta', 'Gamma']),
    })
    const { togglePin, isPinned, pinnedNames } = useModelPins()

    const result = await togglePin('Gamma')

    expect(result).toEqual({ ok: true, pinned: true })
    expect(mockApiPut).toHaveBeenCalledWith('/models/pinned', { items: ['Alpha', 'Beta', 'Gamma'] })
    expect(isPinned('Gamma')).toBe(true)
    expect(pinnedNames.value).toEqual(['Alpha', 'Beta', 'Gamma'])
  })

  it('togglePin removes an existing pin', async () => {
    mockApiPut.mockResolvedValue({ success: true, data: pinnedResponse(['Beta']) })
    const { togglePin, isPinned } = useModelPins()

    const result = await togglePin('Alpha')

    expect(result).toEqual({ ok: true, pinned: false })
    expect(mockApiPut).toHaveBeenCalledWith('/models/pinned', { items: ['Beta'] })
    expect(isPinned('Alpha')).toBe(false)
  })

  it('togglePin refuses to add more than the limit', async () => {
    const { pinnedNames, togglePin, isPinned } = useModelPins()
    pinnedNames.value = ['One', 'Two', 'Three']

    const result = await togglePin('Gamma')

    expect(MAX_PINNED_MODELS).toBe(3)
    expect(result).toEqual({ ok: false, pinned: false, reason: 'limit' })
    expect(mockApiPut).not.toHaveBeenCalled()
    expect(isPinned('Gamma')).toBe(false)
  })

  it('togglePin keeps state when the API call fails', async () => {
    mockApiPut.mockResolvedValue({
      success: false,
      error: { status: 403, message: 'Admin only' },
    })
    const { togglePin, isPinned, pinnedNames } = useModelPins()

    const result = await togglePin('Gamma')

    expect(result).toEqual({ ok: false, pinned: false, reason: 'failed' })
    expect(pinnedNames.value).toEqual(['Alpha', 'Beta'])
    expect(isPinned('Gamma')).toBe(false)
  })

  it('togglePin keeps state when unpin fails', async () => {
    mockApiPut.mockResolvedValue({
      success: false,
      error: { status: 500, message: 'boom' },
    })
    const { togglePin, isPinned, pinnedNames } = useModelPins()

    const result = await togglePin('Alpha')

    expect(result).toEqual({ ok: false, pinned: false, reason: 'failed' })
    expect(pinnedNames.value).toEqual(['Alpha', 'Beta'])
    expect(isPinned('Alpha')).toBe(true)
  })
})
