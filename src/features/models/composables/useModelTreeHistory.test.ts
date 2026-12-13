import { computed, effectScope, ref, toRaw } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { parseNodeAttrs } from '../modelAttrs'
import { createEmptyModelEditorState, type EditorDiagram } from '../types'
import { bumpRowEdit, createModelTreeHistory, withTreeHistoryCleared } from './useModelTreeHistory'
import { useModelEditorEntityDelete } from './useModelEditorEntityDelete'
import { useModelTreeOperations } from './useModelTreeOperations'

vi.mock('@/composables/useApi', () => ({ apiGet: vi.fn() }))
vi.mock('@/composables/useFeatureGrants', () => ({
  useFeatureGrants: () => ({ hasGrant: () => true }),
}))
vi.mock('@/composables/useAuth', async () => {
  const { computed: c } = await import('vue')
  return {
    useAuth: () => ({
      currentUser: c(() => ({ id: 'owner-1', role: 'admin' })),
      isAdmin: c(() => true),
    }),
  }
})

const makeDiagram = (id: string, nodeId: string | null, extra: Partial<EditorDiagram> = {}) =>
  ({
    id,
    name: `Diagram ${id}`,
    version: '2.1.0',
    ownerId: 'owner-1',
    modelId: 'model-1',
    nodeId,
    notationId: 'notation-1',
    diagramTypeId: 'type-1',
    createdAt: null,
    updatedAt: null,
    parsedAttrs: {
      instances: { nodes: [{ id: 'i1', modelNodeId: 'n1' }], edges: [] },
    },
    ...extra,
  }) as unknown as EditorDiagram

const makeState = (diagrams: EditorDiagram[]) => {
  const state = ref(createEmptyModelEditorState())
  state.value.modelId = 'model-1'
  state.value.nodeTypes = [{ id: 'directory', name: 'Directory', ownerId: 'owner-1' }] as never
  state.value.nodes = ['folder-a', 'folder-b'].map(id => ({
    id,
    name: id,
    modelId: 'model-1',
    ownerId: 'owner-1',
    nodeTypeId: 'directory',
    parentNodeId: null,
    parsedAttrs: parseNodeAttrs(null),
  })) as never
  state.value.diagrams = diagrams
  return state
}

// Те же правила, что у markDiagramDeleted в ModelEditor.vue.
const makeMarkDiagramDeleted = (state: ReturnType<typeof makeState>) => (diagramId: string) => {
  const row = state.value.diagrams.find(item => item.id === diagramId)
  if (!row) return
  if (row._isNew) {
    state.value.diagrams = state.value.diagrams.filter(item => item.id !== diagramId)
  } else {
    row._isDeleted = true
    row._isDirty = true
  }
}

const setupDelete = (
  state: ReturnType<typeof makeState>,
  markDiagramDeleted = makeMarkDiagramDeleted(state)
) => {
  const history = createModelTreeHistory()
  const scope = effectScope()
  const api = scope.run(() =>
    useModelEditorEntityDelete({
      state,
      activeDiagram: computed(() => null),
      selectedDiagramId: ref(null),
      isDiagramReadOnly: computed(() => false),
      t: key => key,
      setUiError: vi.fn(),
      discardUnsavedChanges: vi.fn(async () => true),
      applyDiagramSelection: vi.fn(),
      markNodeDeleted: vi.fn(),
      markDiagramDeleted,
      markLinkDeleted: vi.fn(),
      markDiagramDirty: vi.fn(),
      removeNodesFromCurrentDiagram: vi.fn(),
      removeNodesFromCurrentDiagramByInstances: vi.fn(),
      isDiagramOnlyEdgeModelLinkId: () => false,
      isUntypedModelLinkId: () => false,
      selectedModelNodeIds: ref([]),
      selectedInstanceIds: ref([]),
      selectedModelLinkId: ref(null),
      selectedEdgeInstanceId: ref(null),
      selectedCanvasElementId: ref(null),
      diagramInteractionManager: ref(null),
      resetDiagramHistory: vi.fn(),
      isNoteInstance: () => false,
      isContainerInstance: () => false,
      isEdgeAnchorInstance: () => false,
      isDiagramNoteModelNodeId: () => false,
      isDiagramContainerModelNodeId: () => false,
      isEdgeAnchorModelNodeId: () => false,
      copySelectedNotesToClipboard: () => false,
      pasteCopiedNotes: () => false,
      treeHistory: history,
    })
  )!
  return { api, history }
}

describe('diagram delete undo/redo (DGTW-4273)', () => {
  it('restores a saved diagram soft-deleted in the store, with the same id and content', () => {
    const diagram = makeDiagram('d1', 'folder-a')
    const state = makeState([diagram])
    const { api, history } = setupDelete(state)

    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    expect(state.value.diagrams[0]?._isDeleted).toBe(true)
    expect(history.canUndo.value).toBe(true)

    history.undo()

    const restored = state.value.diagrams.find(item => item.id === 'd1')!
    expect(restored._isDeleted).toBeFalsy()
    expect(restored._isDirty).toBeFalsy()
    expect(restored.name).toBe('Diagram d1')
    expect(restored.version).toBe('2.1.0')
    expect(restored.diagramTypeId).toBe('type-1')
    expect(restored.nodeId).toBe('folder-a')
    expect(restored.parsedAttrs.instances.nodes).toHaveLength(1)
  })

  it('restores a local (_isNew) diagram that delete removed from the array', () => {
    const local = makeDiagram('d-new', 'folder-a', { _isNew: true })
    const other = makeDiagram('d2', 'folder-b')
    const state = makeState([other, local])
    const { api, history } = setupDelete(state)

    api.openDiagramDeleteDialog('d-new')
    api.confirmDiagramDelete()
    expect(state.value.diagrams.map(d => d.id)).toEqual(['d2'])

    history.undo()

    expect(state.value.diagrams.map(d => d.id)).toEqual(['d2', 'd-new'])
    expect(toRaw(state.value.diagrams[1])).toBe(local)
    expect(state.value.diagrams[1]?._isNew).toBe(true)
  })

  it('redo deletes the diagram again', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { api, history } = setupDelete(state)

    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    history.undo()
    history.redo()

    expect(state.value.diagrams[0]?._isDeleted).toBe(true)
    expect(history.canRedo.value).toBe(false)
    history.undo()
    expect(state.value.diagrams[0]?._isDeleted).toBeFalsy()
  })
})

describe('stale state and edits after the operation (DGTW-4273)', () => {
  it('restores into the current state.value when it was replaced after delete', () => {
    const local = makeDiagram('d-new', 'folder-a', { _isNew: true })
    const state = makeState([local])
    const { api, history } = setupDelete(state)

    api.openDiagramDeleteDialog('d-new')
    api.confirmDiagramDelete()
    // publishRows заменяет state.value целиком
    state.value = { ...state.value, diagrams: [...state.value.diagrams] }

    history.undo()

    expect(state.value.diagrams.map(d => d.id)).toEqual(['d-new'])
  })

  it('restores unsaved untyped nodes deleted together with the diagram', () => {
    const local = makeDiagram('d-new', 'folder-a', { _isNew: true })
    const state = makeState([local])
    state.value.nodes.push({
      id: 'n-orphan',
      name: 'orphan',
      modelId: 'model-1',
      ownerId: 'owner-1',
      nodeTypeId: 'directory',
      parentNodeId: null,
      parsedAttrs: parseNodeAttrs(null),
      _isNew: true,
    } as never)
    const markDiagramDeleted = (id: string) => {
      makeMarkDiagramDeleted(state)(id)
      // как markNodeDeleted: осиротевший untyped-узел и publishRows
      state.value = {
        ...state.value,
        nodes: state.value.nodes.filter(node => node.id !== 'n-orphan'),
      }
    }
    const { api, history } = setupDelete(state, markDiagramDeleted)

    api.openDiagramDeleteDialog('d-new')
    api.confirmDiagramDelete()
    expect(state.value.nodes.some(node => node.id === 'n-orphan')).toBe(false)

    history.undo()

    expect(state.value.nodes.some(node => node.id === 'n-orphan')).toBe(true)
    expect(state.value.diagrams.map(d => d.id)).toEqual(['d-new'])
  })

  it('keeps the diagram dirty when it was renamed after the move', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const history = createModelTreeHistory()
    const operations = useModelTreeOperations({
      state,
      model: ref({ attrs: JSON.stringify({ treeRootNodeId: 'folder-a' }) }),
      selectedDiagramId: ref(null),
      t: key => key,
      setUiError: vi.fn(),
      clearUiError: vi.fn(),
      markNodeDirty: vi.fn(),
      markDiagramDirty: id => {
        const row = state.value.diagrams.find(item => item.id === id)
        if (row && !row._isNew) row._isDirty = true
        bumpRowEdit(id)
      },
      treeHistory: history,
    })
    operations.handleMoveDiagram('d1', 'folder-b')
    state.value.diagrams[0]!.name = 'Renamed'
    bumpRowEdit('d1')

    history.undo()

    expect(state.value.diagrams[0]?.nodeId).toBe('folder-a')
    expect(state.value.diagrams[0]?._isDirty).toBe(true)
  })

  it('keeps the diagram dirty when it was edited after delete', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { api, history } = setupDelete(state)
    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    state.value.diagrams[0]!.name = 'Renamed while deleted'
    bumpRowEdit('d1')
    history.undo()
    expect(state.value.diagrams[0]?._isDirty).toBe(true)
  })

  it('does not restore into a deleted folder and reports the rejection', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { api, history } = setupDelete(state)
    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    state.value.nodes.find(node => node.id === 'folder-a')!._isDeleted = true

    history.undo()

    expect(state.value.diagrams[0]?._isDeleted).toBe(true)
    expect(history.canUndo.value).toBe(false)
    expect(history.canRedo.value).toBe(false)
  })

  it('compares the canvas depth to 0 when another diagram is open now', () => {
    let depth = 5
    let key: string | null = 'X'
    const history = createModelTreeHistory({
      getCanvasUndoDepth: () => depth,
      getCanvasKey: () => key,
    })
    history.push({ undo: () => {}, redo: () => {} })
    key = 'Z'
    depth = 1
    expect(history.shouldUndoFirst()).toBe(false)
    depth = 0
    expect(history.shouldUndoFirst()).toBe(true)
  })

  it('reports a rejected command and drops it from the stacks', () => {
    const onRejected = vi.fn()
    const history = createModelTreeHistory({ onRejected })
    history.push({ undo: () => false, redo: () => {} })
    history.undo()
    expect(onRejected).toHaveBeenCalledOnce()
    expect(history.canUndo.value).toBe(false)
    expect(history.canRedo.value).toBe(false)
  })
})

describe('diagram move undo/redo (DGTW-4273)', () => {
  const setupMove = (state: ReturnType<typeof makeState>) => {
    const history = createModelTreeHistory()
    const operations = useModelTreeOperations({
      state,
      model: ref({ attrs: JSON.stringify({ treeRootNodeId: 'folder-a' }) }),
      selectedDiagramId: ref(null),
      t: key => key,
      setUiError: vi.fn(),
      clearUiError: vi.fn(),
      markNodeDirty: vi.fn(),
      markDiagramDirty: id => {
        const row = state.value.diagrams.find(item => item.id === id)
        if (row && !row._isNew) row._isDirty = true
        bumpRowEdit(id)
      },
      treeHistory: history,
    })
    return { operations, history }
  }

  it('returns the diagram to its previous folder and clean flag', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { operations, history } = setupMove(state)

    operations.handleMoveDiagram('d1', 'folder-b')
    expect(state.value.diagrams[0]?.nodeId).toBe('folder-b')
    expect(state.value.diagrams[0]?._isDirty).toBe(true)

    history.undo()
    expect(state.value.diagrams[0]?.nodeId).toBe('folder-a')
    expect(state.value.diagrams[0]?._isDirty).toBeFalsy()

    history.redo()
    expect(state.value.diagrams[0]?.nodeId).toBe('folder-b')
    expect(state.value.diagrams[0]?._isDirty).toBe(true)
  })

  it('does not record history for a rejected move', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { operations, history } = setupMove(state)

    operations.handleMoveDiagram('d1', 'folder-a')
    expect(history.canUndo.value).toBe(false)
  })
})

describe('createModelTreeHistory', () => {
  it('drops redo entries after a new command and respects the limit', () => {
    const history = createModelTreeHistory({ limit: 2 })
    const calls: string[] = []
    const cmd = (name: string) => ({
      undo: () => calls.push(`undo ${name}`),
      redo: () => calls.push(`redo ${name}`),
    })
    history.push(cmd('a'))
    history.push(cmd('b'))
    history.push(cmd('c'))
    history.undo()
    history.push(cmd('d'))
    expect(history.canRedo.value).toBe(false)
    history.undo()
    history.undo()
    expect(history.undo()).toBe(false)
    expect(calls).toEqual(['undo c', 'undo d', 'undo b'])
  })

  it('prefers the tree entry only when the canvas has no newer changes', () => {
    let depth = 1
    const history = createModelTreeHistory({
      getCanvasUndoDepth: () => depth,
      getCanvasCanRedo: () => false,
    })
    history.push({ undo: () => {}, redo: () => {} })
    expect(history.shouldUndoFirst()).toBe(true)
    depth = 2
    expect(history.shouldUndoFirst()).toBe(false)
    depth = 0
    expect(history.shouldUndoFirst()).toBe(true)
  })
})

describe('partially loaded tree and reload wrapper (DGTW-4273)', () => {
  // Корневой узел дерева в nodes не грузится (excludeSystem), диаграммы корня имеют nodeId = root.
  const ROOT = 'root-node'

  const setupMove = (
    state: ReturnType<typeof makeState>,
    ensureDiagramAttrsLoaded?: (id: string) => void
  ) => {
    const history = createModelTreeHistory()
    const operations = useModelTreeOperations({
      state,
      model: ref({ attrs: JSON.stringify({ treeRootNodeId: ROOT }) }),
      selectedDiagramId: ref(null),
      t: key => key,
      setUiError: vi.fn(),
      clearUiError: vi.fn(),
      markNodeDirty: vi.fn(),
      markDiagramDirty: id => {
        const row = state.value.diagrams.find(item => item.id === id)
        if (row && !row._isNew) row._isDirty = true
        bumpRowEdit(id)
      },
      ensureDiagramAttrsLoaded,
      treeHistory: history,
    })
    return { operations, history }
  }

  it('undoes the delete of a root-level diagram although the root row is not loaded', () => {
    const state = makeState([makeDiagram('d1', ROOT)])
    const { api, history } = setupDelete(state)
    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    history.undo()
    expect(state.value.diagrams[0]?._isDeleted).toBeFalsy()
  })

  it('undoes the delete of a diagram whose folder scope is not loaded', () => {
    const state = makeState([makeDiagram('d1', 'unloaded-folder')])
    const { api, history } = setupDelete(state)
    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    history.undo()
    expect(state.value.diagrams[0]?._isDeleted).toBeFalsy()
  })

  it('moves a diagram out of the root and back', () => {
    const state = makeState([makeDiagram('d1', ROOT)])
    const { operations, history } = setupMove(state)
    operations.handleMoveDiagram('d1', 'folder-b')
    history.undo()
    expect(state.value.diagrams[0]?.nodeId).toBe(ROOT)
  })

  it('moves a diagram into the root, undoes and redoes it', () => {
    const state = makeState([makeDiagram('d1', 'folder-b')])
    const { operations, history } = setupMove(state)
    operations.handleMoveDiagram('d1', null)
    expect(state.value.diagrams[0]?.nodeId).toBe(ROOT)
    history.undo()
    expect(state.value.diagrams[0]?.nodeId).toBe('folder-b')
    history.redo()
    expect(state.value.diagrams[0]?.nodeId).toBe(ROOT)
  })

  it('does not treat attrs hydration after the move as a user edit', () => {
    const state = makeState([makeDiagram('d1', 'folder-a', { _attrsPending: true })])
    const { operations, history } = setupMove(state, id => {
      const row = state.value.diagrams.find(item => item.id === id)!
      row.parsedAttrs = {
        instances: { nodes: [{ id: 'i9', modelNodeId: 'n9' }], edges: [] },
      } as never
      row._attrsPending = false
    })
    operations.handleMoveDiagram('d1', 'folder-b')
    history.undo()
    expect(state.value.diagrams[0]?.nodeId).toBe('folder-a')
    expect(state.value.diagrams[0]?._isDirty).toBeFalsy()
  })

  it('clears the tree history before running a reload', async () => {
    const history = createModelTreeHistory()
    history.push({ undo: () => {}, redo: () => {} })
    const reload = vi.fn(async (mode?: string) => {
      expect(history.canUndo.value).toBe(false)
      return mode
    })
    const wrapped = withTreeHistoryCleared(history, reload)
    await expect(wrapped('lock')).resolves.toBe('lock')
    expect(reload).toHaveBeenCalledWith('lock')
  })
})

describe('edit counter instead of fingerprint (DGTW-4273)', () => {
  const setup = (state: ReturnType<typeof makeState>) => {
    const history = createModelTreeHistory()
    const operations = useModelTreeOperations({
      state,
      model: ref({ attrs: JSON.stringify({ treeRootNodeId: 'root-node' }) }),
      selectedDiagramId: ref(null),
      t: key => key,
      setUiError: vi.fn(),
      clearUiError: vi.fn(),
      markNodeDirty: vi.fn(),
      markDiagramDirty: id => {
        const row = state.value.diagrams.find(item => item.id === id)
        if (row && !row._isNew) row._isDirty = true
        bumpRowEdit(id)
      },
      treeHistory: history,
    })
    return { operations, history }
  }

  it('keeps the diagram dirty when a type property changed after the move', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { operations, history } = setup(state)
    operations.handleMoveDiagram('d1', 'folder-b')
    // useModelEditorDiagramMeta: меняет parsedAttrs.typeProperties и зовёт только markDiagramDirty
    const row = state.value.diagrams[0]!
    ;(row.parsedAttrs as Record<string, unknown>).typeProperties = { owner: 'x' }
    bumpRowEdit('d1')
    row._isDirty = true

    history.undo()

    expect(state.value.diagrams[0]?.nodeId).toBe('folder-a')
    expect(state.value.diagrams[0]?._isDirty).toBe(true)
  })

  it('keeps the edit counter across row object replacement', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const { operations, history } = setup(state)
    operations.handleMoveDiagram('d1', 'folder-b')
    // setDiagramAttrs подменяет объект строки
    state.value.diagrams = [{ ...state.value.diagrams[0]!, _isDirty: true }]
    bumpRowEdit('d1')
    history.undo()
    expect(state.value.diagrams[0]?._isDirty).toBe(true)
  })

  it('rejects the undo when an unsaved target folder was deleted after the move', () => {
    const state = makeState([makeDiagram('d1', 'folder-x')])
    state.value.nodes.push({
      id: 'folder-x',
      name: 'x',
      modelId: 'model-1',
      ownerId: 'owner-1',
      nodeTypeId: 'directory',
      parentNodeId: null,
      parsedAttrs: parseNodeAttrs(null),
      _isNew: true,
    } as never)
    const { operations, history } = setup(state)
    operations.handleMoveDiagram('d1', 'folder-b')
    // markNodeDeleted убирает _isNew-узел из массива
    state.value.nodes = state.value.nodes.filter(node => node.id !== 'folder-x')

    history.undo()

    expect(state.value.diagrams[0]?.nodeId).toBe('folder-b')
  })
})

describe('redo keeps the dirty flag restorable (DGTW-4273)', () => {
  it('move undo/redo/undo leaves the diagram clean', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    const history = createModelTreeHistory()
    const operations = useModelTreeOperations({
      state,
      model: ref({ attrs: JSON.stringify({ treeRootNodeId: 'root-node' }) }),
      selectedDiagramId: ref(null),
      t: key => key,
      setUiError: vi.fn(),
      clearUiError: vi.fn(),
      markNodeDirty: vi.fn(),
      markDiagramDirty: id => {
        const row = state.value.diagrams.find(item => item.id === id)
        if (row && !row._isNew) row._isDirty = true
        bumpRowEdit(id)
      },
      treeHistory: history,
    })
    operations.handleMoveDiagram('d1', 'folder-b')
    history.undo()
    history.redo()
    history.undo()
    expect(state.value.diagrams[0]?.nodeId).toBe('folder-a')
    expect(state.value.diagrams[0]?._isDirty).toBeFalsy()
  })

  it('delete with orphan nodes and links: undo/redo/undo leaves them clean', () => {
    const state = makeState([makeDiagram('d1', 'folder-a')])
    state.value.nodes.push({
      id: 'n-orphan',
      name: 'orphan',
      modelId: 'model-1',
      ownerId: 'owner-1',
      nodeTypeId: 'directory',
      parentNodeId: null,
      parsedAttrs: parseNodeAttrs(null),
    } as never)
    state.value.links.push({ id: 'l-orphan', sourceId: 'n-orphan', targetId: 'n-orphan' } as never)
    const markDiagramDeleted = (id: string) => {
      makeMarkDiagramDeleted(state)(id)
      bumpRowEdit(id)
      for (const row of [...state.value.nodes, ...state.value.links]) {
        if (row.id === 'n-orphan' || row.id === 'l-orphan') {
          row._isDeleted = true
          row._isDirty = true
          bumpRowEdit(row.id)
        }
      }
    }
    const { api, history } = setupDelete(state, markDiagramDeleted)
    api.openDiagramDeleteDialog('d1')
    api.confirmDiagramDelete()
    history.undo()
    history.redo()
    history.undo()
    for (const row of [
      state.value.diagrams[0]!,
      state.value.nodes.at(-1)!,
      state.value.links[0]!,
    ]) {
      expect(row._isDeleted).toBeFalsy()
      expect(row._isDirty).toBeFalsy()
    }
  })
})
