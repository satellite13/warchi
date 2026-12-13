import { mount } from '@vue/test-utils'
import { defineComponent, nextTick, ref, type Ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiDelete, apiGet, apiPost } from '@/composables/useApi'
import { parseDiagramAttrs } from '../modelAttrs'
import type { ModelEditorState } from '../types'
import { useDiagramRealtimeCollab, type DiagramSpectatorEntry } from './useDiagramRealtimeCollab'

vi.mock('@/composables/useApi', () => ({
  apiGet: vi.fn(),
  apiDelete: vi.fn(),
  apiPost: vi.fn(),
}))

function createState(): ModelEditorState {
  return {
    modelId: 'model-1',
    ownerId: 'owner-1',
    nodes: [],
    links: [],
    diagrams: [
      {
        id: 'diagram-1',
        name: 'Diagram',
        version: '1.0.0',
        modelId: 'model-1',
        ownerId: 'owner-1',
        notationId: 'notation-1',
        nodeId: null,
        parsedAttrs: parseDiagramAttrs(null),
      },
    ],
    notations: [],
    nodeTypes: [],
    linkTypes: [],
    components: [],
    relations: [],
    relationRules: [],
  }
}

function mountCollab(options?: {
  epoch?: string
  isLockHolder?: boolean
  isSpectator?: boolean
  selectedDiagramId?: string | null
  preserveLocalCanvasAfterLockLoss?: boolean
}) {
  const state = ref(createState()) as Ref<ModelEditorState>
  const selectedDiagramId = ref(options?.selectedDiagramId ?? 'diagram-1')
  const currentUserId = ref('user-self')
  const isLockHolder = ref(options?.isLockHolder ?? false)
  const isSpectator = ref(options?.isSpectator ?? false)
  const preserveLocalCanvasAfterLockLoss = ref(options?.preserveLocalCanvasAfterLockLoss ?? false)
  let collab!: ReturnType<typeof useDiagramRealtimeCollab>

  const wrapper = mount(
    defineComponent({
      setup() {
        collab = useDiagramRealtimeCollab({
          state,
          selectedDiagramId,
          currentUserId,
          lockEpoch: ref(options?.epoch ?? null),
          isLockHolder,
          isSpectator,
          preserveLocalCanvasAfterLockLoss,
          getDiagramRenderer: () =>
            ({
              screenToWorld: (x: number, y: number) => ({ x: x + 10, y: y + 20 }),
            }) as never,
        })
        return () => null
      },
    })
  )

  return { wrapper, collab, state, selectedDiagramId, currentUserId, isLockHolder, isSpectator }
}

describe('useDiagramRealtimeCollab', () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.mocked(apiDelete).mockReset()
    vi.mocked(apiGet).mockResolvedValue({
      success: true,
      data: { lockEpoch: 'epoch', revision: 0, snapshot: null },
    })
    vi.mocked(apiPost).mockReset()
    vi.mocked(apiPost).mockResolvedValue({ success: true, data: {} })
    vi.mocked(apiDelete).mockResolvedValue({ success: true, data: undefined })
  })

  it('applies remote diagram live instances for spectators', () => {
    const { collab, state } = mountCollab({ isSpectator: true })

    collab.handleModelTopicBroadcast({
      type: 'diagram_live',
      diagramId: 'diagram-1',
      actorUserId: 'user-other',
      instances: {
        nodes: [{ id: 'node-instance-1', modelNodeId: 'node-1', x: 10, y: 20 }],
        edges: [],
      },
    })

    expect(collab.liveScene.value?.nodes).toEqual([
      { id: 'node-instance-1', modelNodeId: 'node-1', x: 10, y: 20 },
    ])
    expect(state.value.diagrams[0]?.parsedAttrs.instances.nodes).toEqual([])
    expect(collab.liveCanvasEpoch.value).toBe(1)
  })

  it('applies remote live instances for a spectator even when the local row is dirty', () => {
    const { collab, state } = mountCollab({ isSpectator: true })
    state.value.diagrams[0]!._isDirty = true

    collab.handleModelTopicBroadcast({
      type: 'diagram_live',
      diagramId: 'diagram-1',
      actorUserId: 'user-other',
      instances: {
        nodes: [{ id: 'node-instance-1', modelNodeId: 'node-1', x: 10, y: 20 }],
        edges: [],
      },
    })

    expect(collab.liveScene.value?.nodes).toEqual([
      { id: 'node-instance-1', modelNodeId: 'node-1', x: 10, y: 20 },
    ])
    expect(state.value.diagrams[0]?.parsedAttrs.instances.nodes).toEqual([])
    expect(collab.liveCanvasEpoch.value).toBe(1)
  })

  it('ignores remote live instances after lock loss while local canvas is preserved', () => {
    const { collab, state } = mountCollab({
      isSpectator: true,
      preserveLocalCanvasAfterLockLoss: true,
    })
    state.value.diagrams[0]!._isDirty = true

    collab.handleModelTopicBroadcast({
      type: 'diagram_live',
      diagramId: 'diagram-1',
      actorUserId: 'user-other',
      instances: {
        nodes: [{ id: 'node-instance-1', modelNodeId: 'node-1', x: 10, y: 20 }],
        edges: [],
      },
    })

    expect(state.value.diagrams[0]?.parsedAttrs.instances.nodes).toEqual([])
    expect(collab.liveCanvasEpoch.value).toBe(0)
  })

  it('tracks remote editor pointer only for spectator broadcasts from other users', () => {
    const { collab } = mountCollab({ isSpectator: true })

    collab.handleModelTopicBroadcast({
      type: 'diagram_pointer',
      diagramId: 'diagram-1',
      actorUserId: 'user-other',
      worldX: 12,
      worldY: 34,
    })
    expect(collab.remoteEditorPointer.value).toEqual({ worldX: 12, worldY: 34, visible: true })

    collab.handleModelTopicBroadcast({
      type: 'diagram_pointer',
      diagramId: 'diagram-1',
      actorUserId: 'user-self',
      worldX: 99,
      worldY: 99,
    })
    expect(collab.remoteEditorPointer.value).toEqual({ worldX: 12, worldY: 34, visible: true })
  })

  it('updates spectator list only for the lock holder', () => {
    const { collab } = mountCollab({ isLockHolder: true })
    const viewers: DiagramSpectatorEntry[] = [{ userId: 'user-2', displayName: 'Second User' }]

    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      viewers,
    })

    expect(collab.diagramSpectators.value).toEqual(viewers)
  })

  it('keeps spectators when only the lock epoch is refreshed', async () => {
    const lockEpoch = ref('epoch-1')
    const state = ref(createState()) as Ref<ModelEditorState>
    const selectedDiagramId = ref('diagram-1')
    const isLockHolder = ref(true)
    const isSpectator = ref(false)
    let collab!: ReturnType<typeof useDiagramRealtimeCollab>
    mount(
      defineComponent({
        setup() {
          collab = useDiagramRealtimeCollab({
            state,
            selectedDiagramId,
            currentUserId: ref('user-self'),
            lockEpoch,
            isLockHolder,
            isSpectator,
            getDiagramRenderer: () => null as never,
          })
          return () => null
        },
      })
    )
    const viewers: DiagramSpectatorEntry[] = [{ userId: 'user-2', displayName: 'Second User' }]
    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      lockEpoch: 'epoch-1',
      viewers,
    })
    expect(collab.diagramSpectators.value).toEqual(viewers)
    lockEpoch.value = 'epoch-2'
    await nextTick()
    expect(collab.diagramSpectators.value).toEqual(viewers)
  })

  it('sends pointer coordinates in world space for the lock holder', async () => {
    vi.setSystemTime(new Date('2026-01-01T00:00:00.200Z'))
    const { collab } = mountCollab({ isLockHolder: true })
    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      viewers: [{ userId: 'u2', displayName: 'B' }],
    })
    await Promise.resolve()
    await Promise.resolve()

    collab.onCanvasMouseMoveForPointer(5, 6)
    collab.onCanvasMouseLeaveForPointer()

    expect(apiPost).toHaveBeenCalledWith('/diagram-locks/diagram-1/pointer', {
      worldX: 15,
      worldY: 26,
      visible: true,
    })
    expect(apiPost).toHaveBeenCalledWith('/diagram-locks/diagram-1/pointer', {
      worldX: 0,
      worldY: 0,
      visible: false,
    })
  })

  it('publishes a complete new block before spectators arrive but not the pointer', () => {
    const { collab, state } = mountCollab({ isLockHolder: true })
    state.value.nodes.push({
      id: 'm-n1',
      modelId: 'model-1',
      name: 'Unsaved',
      ownerId: 'owner',
      nodeTypeId: 'type',
      _isNew: true,
      parsedAttrs: {
        documentFileId: 'private',
        treeOrder: 0,
        notationComponents: {},
        componentProperties: {},
        typeProperties: { internal: 'private' },
      },
    })
    state.value.diagrams[0]!.parsedAttrs.instances = {
      nodes: [
        {
          id: 'n1',
          modelNodeId: 'm-n1',
          x: 1,
          y: 0,
          attrs: { documentFileId: 'private', diagramStyle: { fillColor: '#ff0000' } },
        },
      ],
      edges: [],
    }

    collab.flushLivePushNow()
    collab.onCanvasMouseMoveForPointer(5, 6)
    collab.onCanvasMouseLeaveForPointer()

    const paths = vi.mocked(apiPost).mock.calls.map(call => String(call[0]))
    expect(paths.some(path => path.endsWith('/pointer'))).toBe(false)
    const payload = vi.mocked(apiPost).mock.calls.find(([p]) => p.endsWith('/live'))?.[1]
    expect(payload).toMatchObject({
      v: 2,
      kind: 'snapshot-chunk',
      upsertModelNodes: [{ id: 'm-n1', name: 'Unsaved' }],
    })
    expect(payload).toMatchObject({
      upsertNodes: [{ attrs: { diagramStyle: { fillColor: '#ff0000' } } }],
    })
    expect(JSON.stringify(payload)).not.toContain('private')
  })

  it('queues a new position while the first snapshot is still being sent', async () => {
    const { collab, state, wrapper } = mountCollab({ isLockHolder: true, epoch: 'epoch' })
    let finish!: () => void
    vi.mocked(apiPost).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = () => resolve({ success: true, data: {} })
        })
    )
    const canvas = state.value.diagrams[0]!.parsedAttrs.instances
    canvas.nodes = [{ id: 'n', modelNodeId: 'node', x: 1, y: 0 }]
    collab.flushLivePushNow()
    canvas.nodes[0]!.x = 95
    collab.flushLivePushNow()
    expect(apiPost).toHaveBeenCalledTimes(1)
    finish()
    await nextTick()
    expect(apiPost).toHaveBeenLastCalledWith(
      '/diagram-locks/diagram-1/live',
      expect.objectContaining({
        baseRevision: 1,
        seq: 2,
        upsertNodes: [expect.objectContaining({ x: 95 })],
      })
    )
    wrapper.unmount()
  })

  it('recovers a missed frame for a second tab, ignores stale epochs and keeps the scene offline', async () => {
    const { collab, state, wrapper } = mountCollab({ isSpectator: true, epoch: 'epoch' })
    await nextTick()
    const snapshot = {
      nodes: [{ id: 'i', modelNodeId: 'n', x: 5, y: 8 }],
      edges: [],
      modelNodes: [{ id: 'n', name: 'New' }],
      modelLinks: [],
    }
    vi.mocked(apiGet).mockResolvedValueOnce({
      success: true,
      data: { lockEpoch: 'epoch', revision: 3, snapshot },
    })
    const broadcast = (lockEpoch: string) =>
      collab.handleModelTopicBroadcast({
        type: 'diagram_live',
        diagramId: 'diagram-1',
        actorUserId: 'user-self',
        instances: { v: 2, lockEpoch, seq: 3, baseRevision: 2, kind: 'patch' },
      })
    broadcast('old')
    expect(apiGet).toHaveBeenCalledTimes(1)
    broadcast('epoch')
    await nextTick()
    expect(collab.liveScene.value).toEqual(snapshot)
    collab.onConnection(false)
    expect(collab.liveStatus.value).toBe('reconnecting')
    expect(collab.liveScene.value).toEqual(snapshot)
    expect(state.value.nodes).toEqual([])
    wrapper.unmount()
  })

  it('does not let an older GET undo a frame received during reconnect', async () => {
    const { collab, wrapper } = mountCollab({ isSpectator: true, epoch: 'epoch' })
    await nextTick()
    let finish!: () => void
    vi.mocked(apiGet).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = () =>
            resolve({ success: true, data: { revision: 0, lockEpoch: 'epoch', snapshot: null } })
        })
    )
    collab.onConnection(false)
    collab.onConnection(true)
    collab.handleModelTopicBroadcast({
      type: 'diagram_live',
      diagramId: 'diagram-1',
      instances: {
        lockEpoch: 'epoch',
        seq: 1,
        baseRevision: 0,
        v: 2,
        kind: 'snapshot-chunk',
        chunkCount: 1,
        chunkIndex: 0,
        upsertNodes: [{ id: 'i', modelNodeId: 'n', x: 0, y: 2 }],
        upsertModelNodes: [{ id: 'n', name: 'Now' }],
        upsertEdges: [],
        upsertModelLinks: [],
        removeNodeIds: [],
        removeEdgeIds: [],
        removeModelNodeIds: [],
        removeModelLinkIds: [],
      },
    })
    finish()
    await nextTick()
    expect(collab.liveScene.value?.modelNodes[0]?.name).toBe('Now')
    wrapper.unmount()
  })

  it('posts a patch of changed instances after a spectator is present', async () => {
    const { collab, state } = mountCollab({ isLockHolder: true })
    const node = { id: 'n1', modelNodeId: 'm-n1', x: 1, y: 0 }
    const edge = {
      id: 'e1',
      modelLinkId: 'l-e1',
      sourceInstanceId: 'n1',
      targetInstanceId: 'n1',
    }
    state.value.diagrams[0]!.parsedAttrs.instances = {
      nodes: [node],
      edges: [edge],
    }

    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      viewers: [{ userId: 'u2', displayName: 'B' }],
    })
    await Promise.resolve()
    await Promise.resolve()

    state.value.diagrams[0]!.parsedAttrs.instances = {
      nodes: [{ ...node, x: 9 }],
      edges: [edge],
    }
    collab.flushLivePushNow()
    await Promise.resolve()
    await Promise.resolve()

    const livePosts = vi
      .mocked(apiPost)
      .mock.calls.filter(call => String(call[0]) === '/diagram-locks/diagram-1/live')
    const last = livePosts.at(-1)?.[1] as Record<string, unknown>
    expect(last.kind).toBe('patch')
    expect(last.upsertNodes).toEqual([{ ...node, x: 9 }])
    expect(last.upsertEdges ?? []).toEqual([])
  })

  it('sends snapshot chunks when a new spectator appears', async () => {
    const { collab, state } = mountCollab({ isLockHolder: true })
    state.value.diagrams[0]!.parsedAttrs.instances = {
      nodes: [{ id: 'n1', modelNodeId: 'm-n1', x: 1, y: 0 }],
      edges: [
        {
          id: 'e1',
          modelLinkId: 'l-e1',
          sourceInstanceId: 'n1',
          targetInstanceId: 'n1',
        },
      ],
    }

    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      viewers: [{ userId: 'u2', displayName: 'B' }],
    })
    await Promise.resolve()
    await Promise.resolve()

    const livePosts = vi
      .mocked(apiPost)
      .mock.calls.filter(call => String(call[0]) === '/diagram-locks/diagram-1/live')
    expect(livePosts.length).toBeGreaterThan(0)
    const body = livePosts[0]?.[1] as Record<string, unknown>
    expect(body.kind).toBe('snapshot-chunk')
    expect(typeof body.seq).toBe('number')
    expect(body.upsertNodes).toEqual([{ id: 'n1', modelNodeId: 'm-n1', x: 1, y: 0 }])
    expect(body.upsertEdges).toEqual([
      {
        id: 'e1',
        modelLinkId: 'l-e1',
        sourceInstanceId: 'n1',
        targetInstanceId: 'n1',
      },
    ])
    expect(body.nodes).toBeUndefined()
    expect(body.edges).toBeUndefined()
  })

  it('does not snapshot again when the same spectator list is rebroadcast', async () => {
    const { collab, state } = mountCollab({ isLockHolder: true })
    state.value.diagrams[0]!.parsedAttrs.instances = {
      nodes: [{ id: 'n1', modelNodeId: 'm-n1', x: 1, y: 0 }],
      edges: [],
    }

    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      viewers: [{ userId: 'u2', displayName: 'B' }],
    })
    await Promise.resolve()
    await Promise.resolve()
    vi.mocked(apiPost).mockClear()

    collab.handleModelTopicBroadcast({
      type: 'diagram_spectators',
      diagramId: 'diagram-1',
      viewers: [{ userId: 'u2', displayName: 'B' }],
    })
    await Promise.resolve()
    await Promise.resolve()

    const livePosts = vi
      .mocked(apiPost)
      .mock.calls.filter(call => String(call[0]) === '/diagram-locks/diagram-1/live')
    expect(livePosts).toHaveLength(0)
  })

  it('applies a remote live payload when instances arrive as a JSON string', () => {
    const { collab } = mountCollab({ isSpectator: true })

    collab.handleModelTopicBroadcast({
      type: 'diagram_live',
      diagramId: 'diagram-1',
      actorUserId: 'user-other',
      instances: JSON.stringify({
        v: 1,
        kind: 'patch',
        seq: 3,
        upsertNodes: [{ id: 'n1', modelNodeId: 'm-n1', x: 4, y: 5 }],
      }),
    })

    expect(collab.liveScene.value?.nodes[0]).toMatchObject({
      id: 'n1',
      x: 4,
      y: 5,
    })
  })

  it('applies a remote patch for spectators', () => {
    const { collab, state } = mountCollab({ isSpectator: true })
    state.value.diagrams[0]!.parsedAttrs.instances = {
      nodes: [
        { id: 'n1', modelNodeId: 'm-n1', x: 1, y: 0 },
        { id: 'gone', modelNodeId: 'm-gone', x: 0, y: 0 },
      ],
      edges: [],
    }

    collab.handleModelTopicBroadcast({
      type: 'diagram_live',
      diagramId: 'diagram-1',
      actorUserId: 'user-other',
      instances: {
        v: 1,
        kind: 'patch',
        seq: 2,
        upsertNodes: [{ id: 'n1', modelNodeId: 'm-n1', x: 9, y: 0 }],
        removeNodeIds: ['gone'],
      },
    })

    expect(collab.liveScene.value?.nodes.map(node => node.id)).toEqual(['n1'])
    expect(collab.liveScene.value?.nodes[0]?.x).toBe(9)
    expect(collab.liveCanvasEpoch.value).toBe(1)
  })

  it('starts and leaves spectator sessions when spectator state changes', async () => {
    const { wrapper, isSpectator } = mountCollab({ isSpectator: false })

    isSpectator.value = true
    await nextTick()
    await nextTick()

    expect(apiPost).toHaveBeenCalledWith('/diagram-locks/diagram-1/spectate', {})

    isSpectator.value = false
    await nextTick()
    await nextTick()
    wrapper.unmount()

    expect(apiDelete).toHaveBeenCalledWith('/diagram-locks/diagram-1/spectate')
  })
})
