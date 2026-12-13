import { clonePlainDeep } from '@/utils/clonePlainDeep'
import type { EditorDiagram, EditorLink, EditorNode } from '../types'
import type { ModelEditorDraftSnapshot } from '../composables/useModelEditorDraft'

export type ModelDraftChangeKind = 'model' | 'diagram' | 'node' | 'link'
export type ModelDraftChangeStatus = 'new' | 'dirty' | 'deleted'

export type ModelDraftChange = {
  kind: ModelDraftChangeKind
  id: string
  name: string
  status: ModelDraftChangeStatus
}

export type DraftModelMeta = {
  id: string
  name: string
  version: string
  ownerId: string
}

export type DraftEditorSlice = {
  nodes: EditorNode[]
  links: EditorLink[]
  diagrams: EditorDiagram[]
  model: DraftModelMeta
}

type FlaggedEntity = {
  id: string
  _isNew?: boolean
  _isDirty?: boolean
  _isDeleted?: boolean
}

const KIND_ORDER: Record<ModelDraftChangeKind, number> = {
  model: 0,
  diagram: 1,
  node: 2,
  link: 3,
}

export function modelDraftChangeKey(change: Pick<ModelDraftChange, 'kind' | 'id'>): string {
  return `${change.kind}:${change.id}`
}

function entityName(name: string | undefined, id: string): string {
  const trimmed = name?.trim()
  return trimmed ? trimmed : id
}

function changeStatus(entity: FlaggedEntity): ModelDraftChangeStatus | null {
  if (entity._isDeleted) return 'deleted'
  if (entity._isNew) return 'new'
  if (entity._isDirty) return 'dirty'
  return null
}

function linkName(item: EditorLink, nodes: EditorNode[]): string {
  const source = nodes.find(node => node.id === item.sourceId)
  const target = nodes.find(node => node.id === item.targetId)
  if (!source && !target) return item.id
  return `${entityName(source?.name, item.sourceId)} → ${entityName(target?.name, item.targetId)}`
}

export function listModelDraftChanges(
  snapshot: ModelEditorDraftSnapshot,
  serverModel: Pick<DraftModelMeta, 'name' | 'version' | 'ownerId'>
): ModelDraftChange[] {
  const changes: ModelDraftChange[] = []
  if (
    snapshot.model.name !== serverModel.name ||
    snapshot.model.version !== serverModel.version ||
    snapshot.model.ownerId !== serverModel.ownerId
  ) {
    changes.push({
      kind: 'model',
      id: snapshot.model.id,
      name: entityName(snapshot.model.name, snapshot.model.id),
      status: 'dirty',
    })
  }

  for (const item of snapshot.diagrams) {
    const status = changeStatus(item)
    if (!status) continue
    changes.push({
      kind: 'diagram',
      id: item.id,
      name: entityName(item.name, item.id),
      status,
    })
  }
  for (const item of snapshot.nodes) {
    const status = changeStatus(item)
    if (!status) continue
    changes.push({
      kind: 'node',
      id: item.id,
      name: entityName(item.name, item.id),
      status,
    })
  }
  for (const item of snapshot.links) {
    const status = changeStatus(item)
    if (!status) continue
    changes.push({
      kind: 'link',
      id: item.id,
      name: linkName(item, snapshot.nodes),
      status,
    })
  }

  changes.sort(
    (left, right) =>
      KIND_ORDER[left.kind] - KIND_ORDER[right.kind] || left.name.localeCompare(right.name, 'ru')
  )
  return changes
}

function replaceById<T extends { id: string }>(items: T[], next: T): T[] {
  const exists = items.some(item => item.id === next.id)
  if (!exists) return [...items, next]
  return items.map(item => (item.id === next.id ? next : item))
}

function removeById<T extends { id: string }>(items: T[], id: string): T[] {
  return items.filter(item => item.id !== id)
}

export function restoreDraftChange(
  editor: DraftEditorSlice,
  draft: ModelEditorDraftSnapshot,
  change: ModelDraftChange
): DraftEditorSlice {
  if (change.kind === 'model') {
    return {
      ...editor,
      model: {
        id: editor.model.id,
        name: draft.model.name,
        version: draft.model.version,
        ownerId: draft.model.ownerId,
      },
    }
  }
  if (change.kind === 'node') {
    const source = draft.nodes.find(item => item.id === change.id)
    if (!source) return editor
    return { ...editor, nodes: replaceById(editor.nodes, clonePlainDeep(source)) }
  }
  if (change.kind === 'link') {
    const source = draft.links.find(item => item.id === change.id)
    if (!source) return editor
    return { ...editor, links: replaceById(editor.links, clonePlainDeep(source)) }
  }
  const source = draft.diagrams.find(item => item.id === change.id)
  if (!source) return editor
  return { ...editor, diagrams: replaceById(editor.diagrams, clonePlainDeep(source)) }
}

export function discardDraftChange(
  draft: ModelEditorDraftSnapshot,
  editor: DraftEditorSlice,
  change: ModelDraftChange
): ModelEditorDraftSnapshot {
  if (change.kind === 'model') {
    return {
      ...draft,
      model: {
        id: draft.model.id,
        name: editor.model.name,
        version: editor.model.version,
        ownerId: editor.model.ownerId,
      },
    }
  }
  if (change.kind === 'node') {
    const source = editor.nodes.find(item => item.id === change.id)
    return {
      ...draft,
      nodes: source
        ? replaceById(draft.nodes, clonePlainDeep(source))
        : removeById(draft.nodes, change.id),
    }
  }
  if (change.kind === 'link') {
    const source = editor.links.find(item => item.id === change.id)
    return {
      ...draft,
      links: source
        ? replaceById(draft.links, clonePlainDeep(source))
        : removeById(draft.links, change.id),
    }
  }
  const source = editor.diagrams.find(item => item.id === change.id)
  return {
    ...draft,
    diagrams: source
      ? replaceById(draft.diagrams, clonePlainDeep(source))
      : removeById(draft.diagrams, change.id),
  }
}

function entityTouched(entity: FlaggedEntity | undefined): boolean {
  return Boolean(entity && (entity._isNew || entity._isDirty || entity._isDeleted))
}

export function mergeUnresolvedDraft(
  base: ModelEditorDraftSnapshot,
  pending: ModelEditorDraftSnapshot,
  unresolved: readonly ModelDraftChange[],
  modelDirty: boolean
): ModelEditorDraftSnapshot {
  const next: ModelEditorDraftSnapshot = {
    ...base,
    model: { ...base.model },
    nodes: base.nodes.map(item => ({ ...item })),
    links: base.links.map(item => ({ ...item })),
    diagrams: base.diagrams.map(item => ({ ...item })),
  }
  for (const change of unresolved) {
    if (change.kind === 'model') {
      if (!modelDirty) next.model = { ...pending.model }
      continue
    }
    if (change.kind === 'node') {
      const pendingEntity = pending.nodes.find(item => item.id === change.id)
      if (!pendingEntity || entityTouched(next.nodes.find(item => item.id === change.id))) continue
      next.nodes = replaceById(next.nodes, clonePlainDeep(pendingEntity))
      continue
    }
    if (change.kind === 'link') {
      const pendingEntity = pending.links.find(item => item.id === change.id)
      if (!pendingEntity || entityTouched(next.links.find(item => item.id === change.id))) continue
      next.links = replaceById(next.links, clonePlainDeep(pendingEntity))
      continue
    }
    const pendingEntity = pending.diagrams.find(item => item.id === change.id)
    if (!pendingEntity || entityTouched(next.diagrams.find(item => item.id === change.id))) continue
    next.diagrams = replaceById(next.diagrams, clonePlainDeep(pendingEntity))
  }
  return next
}
