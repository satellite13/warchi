import { describe, expect, it } from 'vitest'
import { parseDiagramAttrs, parseLinkAttrs, parseNodeAttrs } from '../modelAttrs'
import type { EditorDiagram, EditorLink, EditorNode } from '../types'
import type { ModelEditorDraftSnapshot } from '../composables/useModelEditorDraft'
import {
  draftDependencies,
  withSharedDependencies,
  discardDraftChange,
  listModelDraftChanges,
  mergeUnresolvedDraft,
  modelDraftChangeKey,
  restoreDraftChange,
  type DraftEditorSlice,
} from './modelDraftChanges'

const MODEL_ID = 'model-1'
const SERVER_MODEL = { name: 'Server model', version: '1.0.0', ownerId: 'owner-1' }

function node(overrides: Partial<EditorNode> = {}): EditorNode {
  return {
    id: 'n-1',
    name: 'Node',
    modelId: MODEL_ID,
    ownerId: 'owner-1',
    nodeTypeId: 'nt-1',
    parentNodeId: null,
    parsedAttrs: parseNodeAttrs(null),
    ...overrides,
  }
}

function link(overrides: Partial<EditorLink> = {}): EditorLink {
  return {
    id: 'l-1',
    modelId: MODEL_ID,
    ownerId: 'owner-1',
    sourceId: 'n-1',
    targetId: 'n-2',
    linkTypeId: 'lt-1',
    parsedAttrs: parseLinkAttrs(null),
    ...overrides,
  }
}

function diagram(overrides: Partial<EditorDiagram> = {}): EditorDiagram {
  return {
    id: 'd-1',
    name: 'Diagram',
    version: '1.0.0',
    modelId: MODEL_ID,
    ownerId: 'owner-1',
    notationId: 'not-1',
    nodeId: null,
    parsedAttrs: parseDiagramAttrs(null),
    ...overrides,
  }
}

function snapshot(overrides: Partial<ModelEditorDraftSnapshot> = {}): ModelEditorDraftSnapshot {
  return {
    schemaVersion: 1,
    savedAt: 1_700_000_000_000,
    model: { id: MODEL_ID, name: 'Server model', version: '1.0.0', ownerId: 'owner-1' },
    nodes: [],
    links: [],
    diagrams: [],
    ...overrides,
  }
}

function editor(overrides: Partial<DraftEditorSlice> = {}): DraftEditorSlice {
  return {
    nodes: [],
    links: [],
    diagrams: [],
    model: { id: MODEL_ID, ...SERVER_MODEL },
    ...overrides,
  }
}

describe('listModelDraftChanges', () => {
  it('restores shared dependencies before edges and excludes unrelated changes', () => {
    const source = snapshot({
      nodes: [node({ _isNew: true }), node({ id: 'other', _isNew: true })],
      links: [link({ _isNew: true })],
    })
    const canvas = diagram({ _isDirty: true })
    canvas.parsedAttrs.instances.edges = [
      { id: 'e', modelLinkId: 'l-1', sourceInstanceId: 'a', targetInstanceId: 'b' },
    ]
    const draft = snapshot({ diagrams: [canvas] })
    const joined = withSharedDependencies(draft, [source, draft])
    const items = draftDependencies(joined, listModelDraftChanges(draft, SERVER_MODEL)[0]!)
    expect(items.map(modelDraftChangeKey)).toEqual(['node:n-1', 'link:l-1', 'diagram:d-1'])
    expect(draft.nodes).toEqual([])
  })
  it('lists only flagged entities and a model rename, diagram first among entities', () => {
    const changes = listModelDraftChanges(
      snapshot({
        model: { id: MODEL_ID, name: 'Draft model', version: '1.0.0', ownerId: 'owner-1' },
        nodes: [
          node({ id: 'n-clean' }),
          node({ id: 'n-dirty', name: 'Dirty node', _isDirty: true }),
        ],
        links: [link({ id: 'l-new', sourceId: 'n-dirty', targetId: 'n-clean', _isNew: true })],
        diagrams: [
          diagram({ id: 'd-clean', name: 'Clean' }),
          diagram({ id: 'd-dirty', name: 'Landscape', _isDirty: true }),
        ],
      }),
      SERVER_MODEL
    )

    expect(changes.map(item => modelDraftChangeKey(item))).toEqual([
      'model:model-1',
      'diagram:d-dirty',
      'node:n-dirty',
      'link:l-new',
    ])
    expect(changes[0]).toMatchObject({ kind: 'model', name: 'Draft model', status: 'dirty' })
    expect(changes[1]).toMatchObject({ kind: 'diagram', name: 'Landscape', status: 'dirty' })
    expect(changes[2]).toMatchObject({ kind: 'node', name: 'Dirty node', status: 'dirty' })
    expect(changes[3]).toMatchObject({
      kind: 'link',
      name: 'Dirty node → Node',
      status: 'new',
    })
  })

  it('prefers deleted over new and skips a model whose meta matches the server', () => {
    const changes = listModelDraftChanges(
      snapshot({
        nodes: [node({ _isNew: true, _isDeleted: true, name: 'Gone' })],
      }),
      SERVER_MODEL
    )

    expect(changes).toEqual([
      expect.objectContaining({ kind: 'node', id: 'n-1', name: 'Gone', status: 'deleted' }),
    ])
  })
})

describe('restoreDraftChange', () => {
  it('replaces one node from the draft and leaves the other server node in place', () => {
    const draftNode = node({ id: 'n-1', name: 'Draft node', _isDirty: true })
    const kept = node({ id: 'n-2', name: 'Server node' })
    const draft = snapshot({ nodes: [draftNode, node({ id: 'n-2', name: 'Old', _isDirty: true })] })
    const next = restoreDraftChange(
      editor({ nodes: [node({ id: 'n-1', name: 'Server node' }), kept] }),
      draft,
      {
        kind: 'node',
        id: 'n-1',
        name: 'Draft node',
        status: 'dirty',
      }
    )

    expect(next.nodes.find(item => item.id === 'n-1')).toMatchObject({
      name: 'Draft node',
      _isDirty: true,
    })
    expect(next.nodes.find(item => item.id === 'n-2')).toBe(kept)
    expect(draft.nodes[0]?.name).toBe('Draft node')
  })

  it('inserts a new diagram that exists only in the draft', () => {
    const draftDiagram = diagram({ id: 'd-new', name: 'New diagram', _isNew: true })
    const next = restoreDraftChange(editor(), snapshot({ diagrams: [draftDiagram] }), {
      kind: 'diagram',
      id: 'd-new',
      name: 'New diagram',
      status: 'new',
    })

    expect(next.diagrams).toHaveLength(1)
    expect(next.diagrams[0]).toMatchObject({ id: 'd-new', _isNew: true })
    expect(next.diagrams[0]).not.toBe(draftDiagram)
  })

  it('copies model meta from the draft', () => {
    const next = restoreDraftChange(
      editor(),
      snapshot({
        model: { id: MODEL_ID, name: 'Renamed', version: '1.2.0', ownerId: 'owner-2' },
      }),
      { kind: 'model', id: MODEL_ID, name: 'Renamed', status: 'dirty' }
    )

    expect(next.model).toEqual({
      id: MODEL_ID,
      name: 'Renamed',
      version: '1.2.0',
      ownerId: 'owner-2',
    })
  })
})

describe('discardDraftChange', () => {
  it('drops a new node from the draft and keeps other flagged entities', () => {
    const dirtyDiagram = diagram({ id: 'd-1', name: 'Landscape', _isDirty: true })
    const next = discardDraftChange(
      snapshot({
        nodes: [node({ id: 'n-new', name: 'Only local', _isNew: true })],
        diagrams: [dirtyDiagram],
      }),
      editor(),
      { kind: 'node', id: 'n-new', name: 'Only local', status: 'new' }
    )

    expect(next.nodes).toEqual([])
    expect(next.diagrams[0]).toMatchObject({ id: 'd-1', _isDirty: true })
  })

  it('writes the server diagram back over the draft diagram', () => {
    const serverDiagram = diagram({ id: 'd-1', name: 'Server diagram' })
    const next = discardDraftChange(
      snapshot({ diagrams: [diagram({ id: 'd-1', name: 'Draft diagram', _isDirty: true })] }),
      editor({ diagrams: [serverDiagram] }),
      { kind: 'diagram', id: 'd-1', name: 'Draft diagram', status: 'dirty' }
    )

    expect(next.diagrams[0]).toMatchObject({ name: 'Server diagram' })
    expect(next.diagrams[0]?._isDirty).toBeUndefined()
    expect(next.diagrams[0]).not.toBe(serverDiagram)
  })

  it('restores server model meta in the draft', () => {
    const next = discardDraftChange(
      snapshot({
        model: { id: MODEL_ID, name: 'Draft model', version: '2.0.0', ownerId: 'owner-9' },
      }),
      editor(),
      { kind: 'model', id: MODEL_ID, name: 'Draft model', status: 'dirty' }
    )

    expect(next.model).toEqual({ id: MODEL_ID, ...SERVER_MODEL })
  })
})

describe('mergeUnresolvedDraft', () => {
  it('keeps an untouched pending node and a locally edited one from the editor', () => {
    const pendingNode = node({ id: 'n-pending', name: 'Pending', _isDirty: true })
    const editedNode = node({ id: 'n-edited', name: 'Edited now', _isDirty: true })
    const merged = mergeUnresolvedDraft(
      snapshot({
        savedAt: 20,
        nodes: [node({ id: 'n-pending', name: 'Server' }), editedNode],
      }),
      snapshot({
        savedAt: 10,
        nodes: [pendingNode, node({ id: 'n-edited', name: 'Old draft', _isDirty: true })],
      }),
      [
        { kind: 'node', id: 'n-pending', name: 'Pending', status: 'dirty' },
        { kind: 'node', id: 'n-edited', name: 'Old draft', status: 'dirty' },
      ],
      false
    )

    expect(merged.nodes.find(item => item.id === 'n-pending')).toMatchObject({ name: 'Pending' })
    expect(merged.nodes.find(item => item.id === 'n-edited')).toMatchObject({ name: 'Edited now' })
    expect(merged.savedAt).toBe(20)
  })

  it('puts a pending-only node back and keeps the draft model name until the model is edited', () => {
    const merged = mergeUnresolvedDraft(
      snapshot({
        model: { id: MODEL_ID, name: 'Server model', version: '1.0.0', ownerId: 'owner-1' },
        nodes: [],
      }),
      snapshot({
        model: { id: MODEL_ID, name: 'Draft model', version: '1.0.0', ownerId: 'owner-1' },
        nodes: [node({ id: 'n-new', name: 'Local', _isNew: true })],
      }),
      [
        { kind: 'model', id: MODEL_ID, name: 'Draft model', status: 'dirty' },
        { kind: 'node', id: 'n-new', name: 'Local', status: 'new' },
      ],
      false
    )

    expect(merged.model.name).toBe('Draft model')
    expect(merged.nodes.map(item => item.id)).toEqual(['n-new'])
  })

  it('keeps the editor model name once the model itself was edited', () => {
    const merged = mergeUnresolvedDraft(
      snapshot({
        model: { id: MODEL_ID, name: 'Typed now', version: '1.0.0', ownerId: 'owner-1' },
      }),
      snapshot({
        model: { id: MODEL_ID, name: 'Old draft', version: '1.0.0', ownerId: 'owner-1' },
      }),
      [{ kind: 'model', id: MODEL_ID, name: 'Old draft', status: 'dirty' }],
      true
    )

    expect(merged.model.name).toBe('Typed now')
  })
})
