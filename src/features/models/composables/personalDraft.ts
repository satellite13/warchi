import { ref } from 'vue'
import { apiDelete, apiGet, apiPatch } from '@/composables/useApi'
import { loadJson, removeJson } from '@/utils/localStorage'
import { clonePlainDeep } from '@/utils/clonePlainDeep'
import type { BatchSaveResponse } from './useModelBatchSave'
import type { ModelEditorDraftSnapshot as Snapshot } from './useModelEditorDraft'

type Row =
  | Snapshot['nodes'][number]
  | Snapshot['links'][number]
  | Snapshot['diagrams'][number]
  | Snapshot['model']
type Changes = Record<string, Row>
type Version = { generation: string; revision: number }
export type DraftHead = Version & {
  status: 'empty' | 'active' | 'deleted' | 'expired'
  updatedAt: string | null
  changes: Changes
}
type Copy = {
  base: Version | null
  savedAt: number
  changes: Changes
  removeKeys: string[]
  unresolvedKeys?: string[]
  repairs?: Changes
  synced?: boolean
  remote?: boolean
}
export type DraftStatus = 'local' | 'error' | 'synced' | 'conflict' | 'limit' | 'offline' | ''
// jsonb may reorder keys. Property order is not a new edit; array order is.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>
  const keys = Object.keys(x).filter(k => x[k] !== undefined)
  return (
    keys.length === Object.keys(y).filter(k => y[k] !== undefined).length &&
    keys.every(k => equal(x[k], y[k]))
  )
}
const version = (head: DraftHead | null): Version | null =>
  head && { generation: head.generation, revision: head.revision }
const sameVersion = (a: Version | null, b: Version | null) =>
  !!a && a.generation === b?.generation && a.revision === b.revision

export function draftRows(snapshot: Snapshot): Changes {
  const changes: Changes = {}
  if (snapshot.modelDirty) changes[`model:${snapshot.model.id}`] = snapshot.model
  for (const node of snapshot.nodes) changes[`node:${node.id}`] = node
  for (const link of snapshot.links) changes[`link:${link.id}`] = link
  for (const diagram of snapshot.diagrams) changes[`diagram:${diagram.id}`] = diagram
  return changes
}

/** Rebase references only. The row itself may be an unresolved, independent edit. */
export function remapDraftReferences(rows: Changes, maps: BatchSaveResponse) {
  const { nodeIdMap, linkIdMap } = maps
  const node = (id: string) => nodeIdMap[id] ?? id
  for (const row of Object.values(rows)) {
    if ('parentNodeId' in row && row.parentNodeId) row.parentNodeId = node(row.parentNodeId)
    if ('sourceId' in row) {
      row.sourceId = node(row.sourceId)
      row.targetId = node(row.targetId)
    }
    if ('notationId' in row) {
      if (row.nodeId) row.nodeId = node(row.nodeId)
      for (const n of row.parsedAttrs.instances.nodes) n.modelNodeId = node(n.modelNodeId)
      for (const e of row.parsedAttrs.instances.edges)
        e.modelLinkId = linkIdMap[e.modelLinkId] ?? e.modelLinkId
    }
  }
}

function snapshotOf(copy: Copy, meta: Snapshot['model']): Snapshot {
  const snapshot: Snapshot = {
    schemaVersion: 1,
    model: meta,
    modelDirty: false,
    savedAt: copy.savedAt,
    nodes: [],
    links: [],
    diagrams: [],
    source: copy.remote ? 'remote' : 'local',
  }
  for (const [key, row] of Object.entries(copy.changes)) {
    if (!row?.id || !key.endsWith(`:${row.id}`)) continue
    if (key === `model:${meta.id}`) {
      snapshot.model = row as Snapshot['model']
      snapshot.modelDirty = true
    } else if ('modelId' in row && row.modelId === meta.id && row.parsedAttrs) {
      if (key.startsWith('node:')) snapshot.nodes.push(row as Snapshot['nodes'][number])
      if (key.startsWith('link:')) snapshot.links.push(row as Snapshot['links'][number])
      if (key.startsWith('diagram:')) snapshot.diagrams.push(row as Snapshot['diagrams'][number])
    }
  }
  return snapshot
}

// Each tab owns its own outbox. A server revision belongs to the user/model, not the tab.
export function createPersonalDraft(
  user: string,
  model: string,
  session: string,
  onConflict?: () => void
) {
  const prefix = `warchi:draft:v2:${user}:${model}:`
  const key = prefix + session
  const path = `/models/${model}/my-draft`
  const status = ref<DraftStatus>('')
  let head: DraftHead | null = null
  let current: Copy | null = null
  let busy = false
  let stopped = false
  let localOK = false
  let blocked = false
  let oversized: Copy | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let previous = new Map<string, Copy>()
  let opening = false
  let retryOpen: ReturnType<typeof setTimeout> | null = null
  const owned = new Set<string>()
  const resolved = new Set<string>()
  const undecided = new Set<string>()
  let lastSync = ''
  let repairs: Changes = {}

  function remap(maps: BatchSaveResponse) {
    if (!Object.keys(maps.nodeIdMap).length && !Object.keys(maps.linkIdMap).length) return
    for (const [k, copy] of previous) {
      if (k === key || !equal(loadJson(k), copy)) continue
      const next = clonePlainDeep(copy)
      remapDraftReferences(next.changes, maps)
      if (equal(copy, next)) continue
      try {
        localStorage.setItem(k, JSON.stringify(next))
        previous.set(k, next)
      } catch {
        status.value = 'error'
      }
    }
    const base = { ...head?.changes, ...repairs }
    const unresolved = clonePlainDeep(
      Object.fromEntries(Object.entries(base).filter(([id]) => undecided.has(id)))
    )
    remapDraftReferences(unresolved, maps)
    for (const [id, row] of Object.entries(unresolved)) if (!equal(row, base[id])) repairs[id] = row
    lastSync = ''
  }

  function store(copy: Copy) {
    try {
      localStorage.setItem(key, JSON.stringify(copy))
      localOK = true
    } catch {
      localOK = false
    }
    status.value = localOK ? 'local' : 'error'
  }
  function schedule() {
    if (!stopped && !blocked && !timer && current && oversized !== current) {
      timer = setTimeout(() => {
        timer = null
        void flush()
      }, 4000)
    }
  }
  async function open(meta: Snapshot['model']): Promise<Snapshot[]> {
    if (retryOpen) clearTimeout(retryOpen)
    opening = true
    const result = await apiGet<DraftHead>(path)
    opening = false
    if (stopped) return []
    if (!result.success && [401, 403, 404].includes(result.error.status)) {
      blocked = true
      stopped = true
      return []
    }
    const previousHead = head
    head = result.success ? result.data : null
    if (!head) {
      status.value = 'offline'
      // An editor can open offline with no local writes. In that case no flush would
      // ever discover the remote copy after connectivity returns.
      const checkConnection = async () => {
        if (head || stopped || current) return
        const check = await apiGet<DraftHead>(path)
        if (head || stopped || current) return
        if (check.success) onConflict?.()
        else if (![401, 403, 404].includes(check.error.status))
          retryOpen = setTimeout(() => void checkConnection(), 5000)
      }
      if (onConflict) retryOpen = setTimeout(() => void checkConnection(), 5000)
    }
    const copies: Copy[] = []
    previous = new Map()
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i)
        if (!k?.startsWith(prefix) || (k === key && current)) continue
        const copy = loadJson<Copy>(k)
        if (!copy?.changes || !Array.isArray(copy.removeKeys)) continue
        if (copy.synced && head && head.status !== 'expired') {
          if (head.status === 'deleted' || !sameVersion(copy.base, head)) removeJson(k)
          continue
        }
        previous.set(k, copy)
        copies.push(copy)
      }
    } catch {
      status.value = 'error'
    }
    const remote = clonePlainDeep(head?.changes ?? {})
    if (current && head) {
      // A CAS conflict is model-wide. Keep decisions for unchanged rows, but never
      // replay a decision over a changed row or across a deleted/expired generation.
      const knownBase = sameVersion(current.base, previousHead)
      const sameGeneration = current.base?.generation === head.generation
      const unresolved = new Set(current.unresolvedKeys)
      const unchanged = (id: string) =>
        knownBase &&
        sameGeneration &&
        !unresolved.has(id) &&
        equal(previousHead?.changes[id], remote[id])
      const contested: Changes = {}
      for (const [id, row] of Object.entries(current.changes)) {
        if (unchanged(id) || equal(remote[id], row)) delete remote[id]
        else if (
          id in remote ||
          current.base ||
          head.status === 'deleted' ||
          head.status === 'expired'
        )
          contested[id] = row
      }
      for (const id of current.removeKeys) if (unchanged(id)) delete remote[id]
      if (Object.keys(contested).length)
        copies.push({ ...current, changes: contested, removeKeys: [], repairs: {} })
    }
    repairs = {}
    undecided.clear()
    for (const copy of copies) {
      if (!sameVersion(copy.base, head)) continue
      Object.assign(repairs, copy.repairs)
      Object.assign(remote, copy.repairs)
      for (const k of copy.removeKeys) delete remote[k]
      // A partial decision only rebases resolved edits. Other variants must survive a reload.
      const unresolved = new Set(copy.unresolvedKeys)
      for (const k of Object.keys(copy.changes)) if (!unresolved.has(k)) delete remote[k]
    }
    if (head && Object.keys(remote).length) {
      copies.push({
        base: version(head),
        savedAt: Date.parse(head.updatedAt ?? '') || Date.now(),
        changes: remote,
        removeKeys: [],
        remote: true,
      })
    }
    const seen: Record<string, Row[]> = {}
    const snapshots: Snapshot[] = []
    const stale = (copy: Copy) => !!head && !sameVersion(copy.base, head)
    // If the same row appears twice, prefer the copy with known current provenance.
    for (const copy of copies.sort((a, b) => Number(stale(a)) - Number(stale(b)))) {
      const unique: Changes = {}
      for (const [k, row] of Object.entries(copy.changes)) {
        const entries = (seen[k] ??= [])
        if (entries.some(old => equal(old, row))) continue
        entries.push(row)
        undecided.add(k)
        unique[k] = row
      }
      if (Object.keys(unique).length) {
        const snapshot = snapshotOf({ ...copy, changes: unique }, meta)
        if (stale(copy)) snapshot.staleBase = true
        snapshots.push(snapshot)
      }
    }
    blocked =
      Object.values(seen).some(entries => entries.length > 1) ||
      (!!current &&
        [
          ...Object.keys(current.changes),
          ...current.removeKeys,
          ...Object.keys(current.repairs ?? {}),
        ].some(k => undecided.has(k)))
    if (blocked) status.value = 'conflict'
    else if (head && current) {
      current.base = version(head)
      store(current)
      schedule()
    } else if (head && !current && status.value === 'offline') status.value = ''
    const cleanup = copies.filter(c => c.removeKeys.length && sameVersion(c.base, head))
    if ((cleanup.length || Object.keys(repairs).length) && !current) {
      for (const c of cleanup) for (const k of c.removeKeys) owned.add(k)
      current = {
        base: version(head),
        savedAt: Date.now(),
        changes: {},
        removeKeys: [...owned],
        repairs: { ...repairs },
      }
      schedule()
    }
    return snapshots
  }

  // Only remove entries that still match the copy actually offered for recovery.
  function prune(keys: Set<string>, confirmed = false) {
    if (!keys.size) return
    for (const [k, old] of previous) {
      if (k === key || !equal(loadJson(k), old)) continue
      const rest = { ...old.changes }
      for (const id of keys) delete rest[id]
      const removeKeys = confirmed ? old.removeKeys.filter(id => !keys.has(id)) : old.removeKeys
      if (!Object.keys(rest).length && !removeKeys.length) {
        removeJson(k)
        previous.delete(k)
        continue
      }
      const next = { ...old, changes: rest, removeKeys }
      try {
        localStorage.setItem(k, JSON.stringify(next))
        previous.set(k, next)
      } catch {
        /* retain original */
      }
    }
  }
  function decide(keys: string[]) {
    for (const id of keys) {
      owned.add(id)
      resolved.add(id)
      undecided.delete(id)
      delete repairs[id]
    }
    blocked = false
    lastSync = ''
  }
  function write(snapshot: Snapshot) {
    if (stopped || snapshot.model.id !== model) return
    const changes = draftRows(snapshot)
    if (!current && lastSync === JSON.stringify(changes)) {
      status.value = 'synced'
      return
    }
    const unresolvedKeys = Object.keys(changes).filter(k => undecided.has(k))
    if (unresolvedKeys.length) blocked = true
    for (const k of Object.keys(changes)) owned.add(k)
    const removeKeys = [...owned].filter(k => !(k in changes) && !undecided.has(k))
    if (!removeKeys.length && !Object.keys(changes).length && !Object.keys(repairs).length) return
    if (
      current &&
      equal(current.changes, changes) &&
      equal(current.removeKeys, removeKeys) &&
      equal(current.unresolvedKeys ?? [], unresolvedKeys) &&
      equal(current.repairs, repairs) &&
      !resolved.size
    ) {
      if (status.value === '') status.value = localOK ? 'local' : 'error'
      return
    }
    oversized = null
    current = {
      base: version(head),
      savedAt: snapshot.savedAt,
      changes,
      removeKeys,
      unresolvedKeys,
      repairs: { ...repairs },
    }
    store(current)
    if (localOK) prune(resolved)
    resolved.clear()
    if (blocked) status.value = 'conflict'
    schedule()
  }
  async function flush() {
    if (busy || !current || stopped || blocked || oversized === current) return
    if (opening) {
      schedule()
      return
    }
    busy = true
    try {
      if (!head) {
        const result = await apiGet<DraftHead>(path)
        if (stopped) return
        if (!result.success) {
          if ([401, 403, 404].includes(result.error.status)) {
            blocked = true
            status.value = localOK ? 'local' : 'error'
          }
          return
        }
        head = result.data
        if (head.status !== 'empty') {
          blocked = true
          status.value = 'conflict'
          onConflict?.()
          return
        }
      }
      const sent = current
      const { generation, revision: baseRevision } = head
      const upserts = Object.fromEntries(
        Object.entries({ ...sent.repairs, ...sent.changes }).filter(
          ([k, v]) => !equal(head?.changes[k], v)
        )
      )
      const removeKeys = sent.removeKeys.filter(k => k in head!.changes)
      const hasUpdates = Object.keys(upserts).length > 0
      if (hasUpdates || removeKeys.length) {
        const deleting = !hasUpdates && removeKeys.length === Object.keys(head.changes).length
        const response = deleting
          ? await apiDelete<DraftHead>(
              `${path}?generation=${encodeURIComponent(generation)}&baseRevision=${baseRevision}`
            )
          : await apiPatch<DraftHead>(path, { generation, baseRevision, upserts, removeKeys })
        if (!response.success) {
          const code = response.error.status
          if ([400, 401, 403, 404, 409].includes(code)) {
            blocked = true
            status.value = code === 409 ? 'conflict' : localOK ? 'local' : 'error'
            if (code === 409) onConflict?.()
          } else if (code === 413) {
            oversized = sent
            status.value = localOK ? 'limit' : 'error'
          } else status.value = localOK ? 'local' : 'error'
          return
        }
        head = response.data
      }
      if (stopped) return
      current.base = version(head)
      if (sent !== current) {
        store(current)
        return
      }
      repairs = {}
      delete sent.repairs
      for (const k of sent.removeKeys) owned.delete(k)
      prune(new Set([...sent.removeKeys, ...Object.keys(sent.changes)]), true)
      if (!Object.keys(sent.changes).length) {
        lastSync = ''
        removeJson(key)
        status.value = ''
      } else {
        sent.synced = true
        lastSync = JSON.stringify(sent.changes)
        store(sent)
        status.value = 'synced'
      }
      current = null
    } finally {
      busy = false
      schedule()
    }
  }
  function stop() {
    stopped = true
    if (retryOpen) clearTimeout(retryOpen)
    if (timer) clearTimeout(timer)
  }
  return { open, write, decide, remap, flush, status, stop }
}
