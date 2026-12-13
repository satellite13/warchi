import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from '@/composables/useApi'
import { createEmptyModelEditorState } from '../types'
import {
  ensureDiagramAttrsLoaded,
  ensureDirtyPendingDiagramAttrsLoaded,
} from './ensureDiagramAttrs'
import { toEditorDiagram, toEditorDiagramPreservingLocalAttrs } from './modelEditorMappers'

vi.mock('@/composables/useApi', () => ({
  apiFetch: vi.fn(),
}))

describe('ensureDiagramAttrsLoaded', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('refreshes saved attrs after spectating without clobbering the next holder', async () => {
    const state = createEmptyModelEditorState()
    state.modelId = 'm'
    const data = {
      id: 'd',
      name: 'D',
      modelId: 'm',
      notationId: 'n',
      ownerId: 'u',
      nodeId: null,
      version: '1',
      attrs: '{}',
    }
    state.diagrams = [toEditorDiagram(data, { attrsPending: false })]
    vi.mocked(apiFetch).mockResolvedValue({ success: true, data: { ...data, name: 'Saved' } })
    await ensureDiagramAttrsLoaded(state, 'd', { refreshSaved: true })
    expect(state.diagrams[0]?.name).toBe('Saved')
    const pending = ensureDiagramAttrsLoaded(state, 'd', { refreshSaved: true })
    state.diagrams[0]!._isDirty = true
    state.diagrams[0]!.name = 'Next holder'
    await pending
    expect(state.diagrams[0]?.name).toBe('Next holder')
  })

  it('passes AbortSignal and preserves API status/code on hydration failure', async () => {
    const state = createEmptyModelEditorState()
    state.modelId = 'model-1'
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]
    const controller = new AbortController()
    vi.mocked(apiFetch).mockResolvedValue({
      success: false,
      error: {
        status: 413,
        message: 'Diagram attrs too large',
        details: { code: 'DIAGRAM_ATTRS_LIMIT_EXCEEDED' },
      },
    })

    await expect(
      ensureDiagramAttrsLoaded(() => state, 'diagram-1', {
        expectedModelId: 'model-1',
        signal: controller.signal,
      })
    ).rejects.toMatchObject({
      status: 413,
      code: 'DIAGRAM_ATTRS_LIMIT_EXCEEDED',
      message: 'Diagram attrs too large',
    })
    expect(apiFetch).toHaveBeenCalledWith('/diagrams/diagram-1', {
      method: 'GET',
      signal: controller.signal,
    })
  })

  it('deduplicates guarded hydration calls that share the same AbortSignal', async () => {
    const state = createEmptyModelEditorState()
    state.modelId = 'model-1'
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]
    const controller = new AbortController()
    vi.mocked(apiFetch).mockResolvedValue({
      success: true,
      data: {
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      },
    })

    await Promise.all([
      ensureDiagramAttrsLoaded(() => state, 'diagram-1', {
        expectedModelId: 'model-1',
        signal: controller.signal,
      }),
      ensureDiagramAttrsLoaded(() => state, 'diagram-1', {
        expectedModelId: 'model-1',
        signal: controller.signal,
      }),
    ])

    expect(apiFetch).toHaveBeenCalledTimes(1)
  })

  it('hydrates pending diagram attrs from GET /diagrams/{id}', async () => {
    const state = createEmptyModelEditorState()
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]
    expect(state.diagrams[0]?._attrsPending).toBe(true)

    vi.mocked(apiFetch).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[{"id":"i1","modelNodeId":"n1"}],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      },
    })

    const hydrated = await ensureDiagramAttrsLoaded(() => state, 'diagram-1')

    expect(apiFetch).toHaveBeenCalledWith('/diagrams/diagram-1', {
      method: 'GET',
      signal: undefined,
    })
    expect(hydrated?._attrsPending).toBe(false)
    expect(hydrated?.parsedAttrs.instances.nodes).toHaveLength(1)
    expect(state.diagrams[0]?._attrsPending).toBe(false)
  })

  it('keeps live-applied instances when GET hydration finishes later', async () => {
    const state = createEmptyModelEditorState()
    state.modelId = 'model-1'
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]
    let finishRequest!: (value: Awaited<ReturnType<typeof apiFetch>>) => void
    vi.mocked(apiFetch).mockReturnValueOnce(
      new Promise(resolve => {
        finishRequest = resolve
      })
    )

    const hydration = ensureDiagramAttrsLoaded(() => state, 'diagram-1', {
      expectedModelId: 'model-1',
    })
    const row = state.diagrams[0]!
    row._liveCanvasEpoch = 1
    row.parsedAttrs = {
      instances: {
        nodes: [{ id: 'i1', modelNodeId: 'n1', x: 90, y: 40 }],
        edges: [],
      },
    }

    finishRequest({
      success: true,
      data: {
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[{"id":"i1","modelNodeId":"n1","x":10,"y":4}],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      },
    })

    const hydrated = await hydration
    expect(hydrated?.parsedAttrs.instances.nodes[0]).toMatchObject({ id: 'i1', x: 90, y: 40 })
    expect(state.diagrams[0]?.parsedAttrs.instances.nodes[0]).toMatchObject({ x: 90, y: 40 })
    expect(state.diagrams[0]?._liveCanvasEpoch).toBe(1)
    expect(state.diagrams[0]?._attrsPending).toBe(false)
  })

  it('skips fetch when attrs already loaded', async () => {
    const state = createEmptyModelEditorState()
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      }),
    ]

    await ensureDiagramAttrsLoaded(state, 'diagram-1')
    expect(apiFetch).not.toHaveBeenCalled()
  })

  it('keeps a local folder move when hydrating a dirty pending diagram', async () => {
    const state = createEmptyModelEditorState()
    state.diagrams = [
      {
        ...toEditorDiagram({
          id: 'diagram-1',
          name: 'D',
          version: '1.0.0',
          modelId: 'model-1',
          ownerId: 'owner-1',
          notationId: 'notation-1',
          nodeId: null,
          attrs: null,
          createdAt: null,
          updatedAt: null,
        }),
        nodeId: 'folder-1',
        _isDirty: true,
      },
    ]

    vi.mocked(apiFetch).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'diagram-1',
        name: 'D',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[{"id":"i1","modelNodeId":"n1"}],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      },
    })

    const hydrated = await ensureDiagramAttrsLoaded(() => state, 'diagram-1')

    expect(hydrated?.nodeId).toBe('folder-1')
    expect(hydrated?._isDirty).toBe(true)
    expect(hydrated?.parsedAttrs.instances.nodes).toHaveLength(1)
    expect(state.diagrams[0]?.nodeId).toBe('folder-1')
  })

  it('does not apply hydration after the model generation changes', async () => {
    const state = createEmptyModelEditorState()
    state.modelId = 'model-1'
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'Old model diagram',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]
    let finishRequest!: (value: Awaited<ReturnType<typeof apiFetch>>) => void
    vi.mocked(apiFetch).mockReturnValueOnce(
      new Promise(resolve => {
        finishRequest = resolve
      })
    )

    const hydration = ensureDiagramAttrsLoaded(() => state, 'diagram-1', {
      expectedModelId: 'model-1',
    })
    state.modelId = 'model-2'
    state.diagrams = [
      toEditorDiagram({
        id: 'diagram-1',
        name: 'New model diagram',
        version: '1.0.0',
        modelId: 'model-2',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]
    finishRequest({
      success: true,
      data: {
        id: 'diagram-1',
        name: 'Old model diagram',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[{"id":"old","modelNodeId":"old-node"}],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      },
    })

    await expect(hydration).resolves.toBeNull()
    expect(state.modelId).toBe('model-2')
    expect(state.diagrams[0]?.name).toBe('New model diagram')
    expect(state.diagrams[0]?._attrsPending).toBe(true)
  })

  it('ensureDirtyPendingDiagramAttrsLoaded hydrates only dirty pending diagrams', async () => {
    const state = createEmptyModelEditorState()
    state.diagrams = [
      {
        ...toEditorDiagram({
          id: 'dirty-pending',
          name: 'A',
          version: '1.0.0',
          modelId: 'model-1',
          ownerId: 'owner-1',
          notationId: 'notation-1',
          nodeId: null,
          attrs: null,
          createdAt: null,
          updatedAt: null,
        }),
        _isDirty: true,
      },
      toEditorDiagram({
        id: 'clean-pending',
        name: 'B',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      }),
    ]

    vi.mocked(apiFetch).mockResolvedValue({
      success: true,
      data: {
        id: 'dirty-pending',
        name: 'A',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: '{"instances":{"nodes":[{"id":"i1","modelNodeId":"n1"}],"edges":[]}}',
        createdAt: null,
        updatedAt: null,
      },
    })

    await ensureDirtyPendingDiagramAttrsLoaded(() => state)

    expect(apiFetch).toHaveBeenCalledTimes(1)
    expect(apiFetch).toHaveBeenCalledWith('/diagrams/dirty-pending', {
      method: 'GET',
      signal: undefined,
    })
    expect(state.diagrams[0]?._attrsPending).toBe(false)
    expect(state.diagrams[1]?._attrsPending).toBe(true)
  })
})

describe('toEditorDiagramPreservingLocalAttrs', () => {
  it('keeps hydrated attrs when remote list omits attrs', () => {
    const previous = [
      {
        ...toEditorDiagram({
          id: 'diagram-1',
          name: 'Old',
          version: '1.0.0',
          modelId: 'model-1',
          ownerId: 'owner-1',
          notationId: 'notation-1',
          nodeId: null,
          attrs: '{"instances":{"nodes":[{"id":"i1","modelNodeId":"n1"}],"edges":[]}}',
          createdAt: null,
          updatedAt: null,
        }),
        _attrsPending: false,
        _liveCanvasEpoch: 3,
      },
    ]
    const next = toEditorDiagramPreservingLocalAttrs(
      {
        id: 'diagram-1',
        name: 'Remote',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        attrs: null,
        createdAt: null,
        updatedAt: null,
      },
      previous
    )

    expect(next.name).toBe('Remote')
    expect(next._attrsPending).toBe(false)
    expect(next._liveCanvasEpoch).toBe(3)
    expect(next.parsedAttrs.instances.nodes).toHaveLength(1)
  })
})
