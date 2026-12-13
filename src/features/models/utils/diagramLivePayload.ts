import type { DiagramEdgeInstance, DiagramNodeInstance, ScopedCustomValues } from '../modelAttrs'
import { parseEntityAttrs, parseTypeAttrs, type CustomProperty } from '@/domain/attrs/notationAttrs'
import type { EditorNode, EditorLink, EditorDiagram, ModelEditorState } from '../types'
import { clonePlainDeep } from '@/utils/clonePlainDeep'

export const LIVE_CHUNK_MAX_BYTES = 400 * 1024

export type LiveScene = DiagramInstances & { modelNodes: EditorNode[]; modelLinks: EditorLink[] }
export type LiveSnapshot = { lockEpoch: string; revision: number; snapshot: LiveScene | null }
export type LiveFrame = DiagramLivePatch & {
  v: 2
  kind: 'patch' | 'snapshot-chunk'
  lockEpoch?: string
  seq: number
  baseRevision: number
  chunkIndex: number
  chunkCount: number
  upsertModelNodes: EditorNode[]
  upsertModelLinks: EditorLink[]
  removeModelNodeIds: string[]
  removeModelLinkIds: string[]
}

const visualKeys = new Set([
  'notationComponentId',
  'boundaryAttach',
  'zIndex',
  'containerLabel',
  'isContainer',
  'isEdgeAnchor',
  'hostEdgeInstanceId',
  'isNote',
  'isDirectoryNote',
  'noteText',
  'isDiagramOnly',
  'label',
  'controlPoints',
  'fromOutlineParam',
  'toOutlineParam',
  'fromPortId',
  'toPortId',
  'labelPosition',
  'labelOffset',
])

function visualValues(
  values: Record<string, unknown>,
  properties: CustomProperty[] | undefined,
  style: string,
  prefix: '$' | '#'
) {
  const result: Record<string, unknown> = {}
  for (const prop of properties ?? []) {
    if (prop.interactiveKind === 'document') continue
    if (!style.includes(`"${prop.id}"`) && !style.includes(`${prefix}{${prop.name}}`)) continue
    for (const key of [prop.id, prop.name]) {
      const value = values?.[key]
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        result[key] = value
    }
  }
  return result
}

/** Only bindings for this notation are needed. Tree, user metadata, documents and dirty flags stay local. */
export function projectLiveScene(state: ModelEditorState, diagram: EditorDiagram): LiveScene {
  const instances = diagram.parsedAttrs.instances
  const notation = diagram.notationId
  const nodeRows = new Map(state.nodes.map(n => [n.id, n]))
  const linkRows = new Map(state.links.map(l => [l.id, l]))
  const bindings = new Map(
    [...state.components, ...state.relations]
      .filter(b => b.notationId === notation)
      .map(b => [b.id, b])
  )
  const types = new Map([...state.nodeTypes, ...state.linkTypes].map(t => [t.id, t]))
  const styles = new Map<string, ReturnType<typeof parseEntityAttrs>>()
  const typeProps = new Map<string, CustomProperty[]>()
  const projectedNodes = new Map<string, EditorNode>()
  const projectedLinks = new Map<string, EditorLink>()

  function project(
    attrs: Record<string, unknown> | undefined,
    binding: string | undefined,
    type: string | undefined,
    values: Record<string, unknown> | undefined,
    scoped: ScopedCustomValues | undefined,
    field: 'componentProperties' | 'relationProperties'
  ) {
    const visual = Object.fromEntries(
      Object.entries(attrs ?? {}).filter(([key]) => visualKeys.has(key))
    )
    if (attrs?.diagramStyle)
      visual.diagramStyle = parseEntityAttrs(
        JSON.stringify({ diagramStyle: attrs.diagramStyle })
      ).diagramStyle
    if (binding && !styles.has(binding))
      styles.set(binding, parseEntityAttrs(bindings.get(binding)?.attrs ?? null))
    if (type && !typeProps.has(type))
      typeProps.set(type, parseTypeAttrs(types.get(type)?.attrs ?? null).customProperties ?? [])
    const descriptor = binding ? styles.get(binding) : undefined
    const style = JSON.stringify([descriptor?.diagramStyle, visual.diagramStyle])
    const pick = (map?: ScopedCustomValues): ScopedCustomValues => {
      if (!notation || !binding || !map?.[notation]?.[binding]) return {}
      const selected = visualValues(
        map[notation][binding],
        descriptor?.customProperties,
        style,
        '$'
      )
      return Object.keys(selected).length ? { [notation]: { [binding]: selected } } : {}
    }
    if (attrs?.[field]) visual[field] = pick(attrs[field] as ScopedCustomValues)
    return {
      visual,
      typeValues: visualValues(values ?? {}, type ? typeProps.get(type) : undefined, style, '#'),
      scoped: pick(scoped),
    }
  }

  const nodes: DiagramNodeInstance[] = []
  const edges: DiagramEdgeInstance[] = []
  for (const { id, modelNodeId, x, y, width, height, attrs } of instances.nodes) {
    const row = nodeRows.get(modelNodeId)
    if (row?._isDeleted) continue
    const binding = row?.parsedAttrs.notationComponents[notation]?.componentId
    const { visual, typeValues, scoped } = project(
      attrs,
      attrs?.notationComponentId ?? binding,
      row?.nodeTypeId,
      row?.parsedAttrs.typeProperties,
      row?.parsedAttrs.componentProperties,
      'componentProperties'
    )
    nodes.push({ id, modelNodeId, x, y, width, height, ...(attrs ? { attrs: visual } : {}) })
    if (!row) continue
    const previous = projectedNodes.get(row.id)?.parsedAttrs
    projectedNodes.set(row.id, {
      id: row.id,
      name: row.name,
      modelId: diagram.modelId,
      ownerId: '',
      nodeTypeId: row.nodeTypeId,
      parsedAttrs: {
        treeOrder: 0,
        notationComponents: binding ? { [notation]: { componentId: binding } } : {},
        componentProperties: {
          [notation]: { ...previous?.componentProperties[notation], ...scoped[notation] },
        },
        typeProperties: { ...previous?.typeProperties, ...typeValues },
      },
    })
  }
  const visible = new Set(nodes.map(n => n.id))
  for (const { id, modelLinkId, sourceInstanceId, targetInstanceId, attrs } of instances.edges) {
    const row = linkRows.get(modelLinkId)
    if (row?._isDeleted || !visible.has(sourceInstanceId) || !visible.has(targetInstanceId))
      continue
    const binding = row?.parsedAttrs.notationRelations[notation]?.relationId
    const { visual, typeValues, scoped } = project(
      attrs,
      binding,
      row?.linkTypeId,
      row?.parsedAttrs.typeProperties,
      row?.parsedAttrs.relationProperties,
      'relationProperties'
    )
    edges.push({
      id,
      modelLinkId,
      sourceInstanceId,
      targetInstanceId,
      ...(attrs ? { attrs: visual } : {}),
    })
    if (!row) continue
    projectedLinks.set(row.id, {
      id: row.id,
      sourceId: row.sourceId,
      targetId: row.targetId,
      modelId: diagram.modelId,
      ownerId: '',
      linkTypeId: row.linkTypeId,
      parsedAttrs: {
        notationRelations: binding ? { [notation]: { relationId: binding } } : {},
        relationProperties: scoped,
        typeProperties: typeValues,
      },
    })
  }
  const modelNodes = [...projectedNodes.values()]
  const modelLinks = [...projectedLinks.values()]
  return clonePlainDeep({ nodes, edges, modelNodes, modelLinks })
}

function delta<T extends { id: string }>(prev: T[], next: T[]) {
  const old = new Map(prev.map(row => [row.id, row]))
  const changed = next.filter(row => {
    const before = old.get(row.id)
    old.delete(row.id)
    return !before || fingerprint(before) !== fingerprint(row)
  })
  return { changed, removed: [...old.keys()] }
}

/** Measure each entry once, including deletion IDs. Even an empty snapshot has one packet. */
export function liveFrames(
  before: LiveScene | null,
  after: LiveScene,
  baseRevision: number,
  limit = LIVE_CHUNK_MAX_BYTES
): LiveFrame[] {
  const empty = (): LiveFrame => ({
    v: 2,
    kind: before ? 'patch' : 'snapshot-chunk',
    baseRevision,
    seq: baseRevision + 1,
    chunkIndex: 0,
    chunkCount: 1,
    upsertNodes: [],
    upsertEdges: [],
    removeNodeIds: [],
    removeEdgeIds: [],
    upsertModelNodes: [],
    upsertModelLinks: [],
    removeModelNodeIds: [],
    removeModelLinkIds: [],
  })
  const modelNodes = delta(before?.modelNodes ?? [], after.modelNodes)
  const modelLinks = delta(before?.modelLinks ?? [], after.modelLinks)
  const changes = {
    ...diffDiagramInstances(before ?? { nodes: [], edges: [] }, after),
    upsertModelNodes: modelNodes.changed,
    removeModelNodeIds: modelNodes.removed,
    upsertModelLinks: modelLinks.changed,
    removeModelLinkIds: modelLinks.removed,
  }
  const parts: LiveFrame[] = []
  let frame = empty()
  const overhead = utf8ByteLength(JSON.stringify(frame)) + 24
  let bytes = overhead
  for (const field of Object.keys(changes) as (keyof typeof changes)[]) {
    for (const entry of changes[field]) {
      const size = utf8ByteLength(JSON.stringify(entry)) + 1
      if (size + overhead > limit) throw new RangeError('Live entry exceeds packet size')
      if (bytes + size > limit) {
        parts.push(frame)
        frame = empty()
        bytes = overhead
      }
      const list: unknown[] = frame[field]
      list.push(entry)
      bytes += size
    }
  }
  if (bytes > overhead || !before) parts.push(frame)
  return parts.map((part, chunkIndex) => ({ ...part, chunkIndex, chunkCount: parts.length }))
}

export type DiagramInstances = {
  nodes: DiagramNodeInstance[]
  edges: DiagramEdgeInstance[]
}

export type DiagramLiveEnvelope = {
  v: 1
  kind: 'patch' | 'snapshot-chunk'
  seq: number
  upsertNodes?: DiagramNodeInstance[]
  upsertEdges?: DiagramEdgeInstance[]
  removeNodeIds?: string[]
  removeEdgeIds?: string[]
  chunkIndex?: number
  chunkCount?: number
}

export type DiagramLivePatch = {
  upsertNodes: DiagramNodeInstance[]
  upsertEdges: DiagramEdgeInstance[]
  removeNodeIds: string[]
  removeEdgeIds: string[]
}

const instanceKey = (item: { id: string }): string => item.id
const fingerprint = (item: unknown): string => JSON.stringify(item)

export function isEmptyLivePatch(patch: DiagramLivePatch): boolean {
  return (
    patch.upsertNodes.length === 0 &&
    patch.upsertEdges.length === 0 &&
    patch.removeNodeIds.length === 0 &&
    patch.removeEdgeIds.length === 0
  )
}

export function diffDiagramInstances(
  previous: DiagramInstances,
  next: DiagramInstances
): DiagramLivePatch {
  const prevNodes = new Map(previous.nodes.map(n => [instanceKey(n), n]))
  const prevEdges = new Map(previous.edges.map(e => [instanceKey(e), e]))
  const nextNodeIds = new Set(next.nodes.map(instanceKey))
  const nextEdgeIds = new Set(next.edges.map(instanceKey))

  const upsertNodes = next.nodes.filter(n => {
    const prev = prevNodes.get(n.id)
    return !prev || fingerprint(prev) !== fingerprint(n)
  })
  const upsertEdges = next.edges.filter(e => {
    const prev = prevEdges.get(e.id)
    return !prev || fingerprint(prev) !== fingerprint(e)
  })
  const removeNodeIds = [...prevNodes.keys()].filter(id => !nextNodeIds.has(id))
  const removeEdgeIds = [...prevEdges.keys()].filter(id => !nextEdgeIds.has(id))
  return { upsertNodes, upsertEdges, removeNodeIds, removeEdgeIds }
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

type LiveChunkDraft = {
  upsertNodes: DiagramNodeInstance[]
  upsertEdges: DiagramEdgeInstance[]
  removeNodeIds: string[]
  removeEdgeIds: string[]
}

const draftHasUpsert = (draft: LiveChunkDraft): boolean =>
  draft.upsertNodes.length > 0 || draft.upsertEdges.length > 0

const draftHasPayload = (draft: LiveChunkDraft): boolean =>
  draftHasUpsert(draft) || draft.removeNodeIds.length > 0 || draft.removeEdgeIds.length > 0

export function chunkLiveEnvelope(
  envelope: DiagramLiveEnvelope,
  maxBytes: number
): DiagramLiveEnvelope[] {
  const upsertNodes = envelope.upsertNodes ?? []
  const upsertEdges = envelope.upsertEdges ?? []
  const removeNodeIds = envelope.removeNodeIds ?? []
  const removeEdgeIds = envelope.removeEdgeIds ?? []

  if (
    upsertNodes.length === 0 &&
    upsertEdges.length === 0 &&
    removeNodeIds.length === 0 &&
    removeEdgeIds.length === 0
  ) {
    return []
  }

  const measure = (draft: LiveChunkDraft): number =>
    utf8ByteLength(
      JSON.stringify({
        v: envelope.v,
        kind: envelope.kind,
        seq: envelope.seq,
        upsertNodes: draft.upsertNodes,
        upsertEdges: draft.upsertEdges,
        removeNodeIds: draft.removeNodeIds,
        removeEdgeIds: draft.removeEdgeIds,
        chunkIndex: 0,
        chunkCount: 1,
      })
    )

  const emptyDraft = (withRemoves: boolean): LiveChunkDraft => ({
    upsertNodes: [],
    upsertEdges: [],
    removeNodeIds: withRemoves ? [...removeNodeIds] : [],
    removeEdgeIds: withRemoves ? [...removeEdgeIds] : [],
  })

  const drafts: LiveChunkDraft[] = []
  let current = emptyDraft(true)

  const closeCurrent = (): void => {
    drafts.push(current)
    current = emptyDraft(false)
  }

  const addItem = (
    kind: 'node' | 'edge',
    item: DiagramNodeInstance | DiagramEdgeInstance
  ): void => {
    const candidate: LiveChunkDraft = {
      upsertNodes:
        kind === 'node'
          ? [...current.upsertNodes, item as DiagramNodeInstance]
          : current.upsertNodes,
      upsertEdges:
        kind === 'edge'
          ? [...current.upsertEdges, item as DiagramEdgeInstance]
          : current.upsertEdges,
      removeNodeIds: current.removeNodeIds,
      removeEdgeIds: current.removeEdgeIds,
    }
    if (measure(candidate) > maxBytes && draftHasUpsert(current)) {
      closeCurrent()
      current = {
        upsertNodes: kind === 'node' ? [item as DiagramNodeInstance] : [],
        upsertEdges: kind === 'edge' ? [item as DiagramEdgeInstance] : [],
        removeNodeIds: [],
        removeEdgeIds: [],
      }
      return
    }
    current = candidate
  }

  for (const item of upsertNodes) {
    addItem('node', item)
  }
  for (const item of upsertEdges) {
    addItem('edge', item)
  }
  if (draftHasPayload(current)) {
    drafts.push(current)
  }

  return drafts.map((draft, index) => ({
    v: envelope.v,
    kind: envelope.kind,
    seq: envelope.seq,
    upsertNodes: draft.upsertNodes,
    upsertEdges: draft.upsertEdges,
    removeNodeIds: draft.removeNodeIds,
    removeEdgeIds: draft.removeEdgeIds,
    chunkIndex: index,
    chunkCount: drafts.length,
  }))
}
