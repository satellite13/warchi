import { describe, it, expect, vi, beforeEach } from 'vitest'
import { apiDelete, apiGet, apiPatch } from '@/composables/useApi'
import { createPersonalDraft, type DraftHead } from './personalDraft'
import type { ModelEditorDraftSnapshot } from './useModelEditorDraft'

vi.mock('@/composables/useApi', () => ({ apiGet: vi.fn(), apiPatch: vi.fn(), apiDelete: vi.fn() }))
const empty: DraftHead = {
  generation: 'gen',
  revision: 0,
  status: 'empty',
  changes: {},
  updatedAt: null,
}
const meta = { id: 'm', ownerId: 'u', name: 'M', version: '1' }
function snap(name: string): ModelEditorDraftSnapshot {
  return {
    schemaVersion: 1,
    savedAt: 12,
    model: meta,
    nodes: [
      {
        id: 'n',
        name,
        modelId: 'm',
        parsedAttrs: {},
        _isDirty: true,
      } as ModelEditorDraftSnapshot['nodes'][number],
    ],
    links: [],
    diagrams: [],
  }
}
describe('personal model draft', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    localStorage.clear()
    vi.mocked(apiGet).mockResolvedValue({ success: true, data: empty })
  })
  it('separates authors and tab copies and detects divergence', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    const b = createPersonalDraft('u', 'm', 'b')
    await Promise.all([a.open(meta), b.open(meta)])
    a.write(snap('left'))
    b.write(snap('right'))
    expect(await createPersonalDraft('other', 'm', 'c').open(meta)).toHaveLength(0)
    const copies = await createPersonalDraft('u', 'm', 'd').open(meta)
    expect(copies.map(c => c.nodes[0]?.name).sort()).toEqual(['left', 'right'])
  })
  it('never acknowledges newer edits while an older request is in flight', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.write(snap('left'))
    vi.mocked(apiPatch).mockImplementationOnce(async () => {
      a.write(snap('right'))
      return {
        success: true,
        data: {
          ...empty,
          status: 'active',
          revision: 1,
          changes: { 'node:n': snap('left').nodes[0] },
        },
      }
    })
    await a.flush()
    expect(a.status.value).toBe('local')
    expect(apiPatch).toHaveBeenCalledWith(
      '/models/m/my-draft',
      expect.objectContaining({
        baseRevision: 0,
        upserts: { 'node:n': expect.objectContaining({ name: 'left' }) },
      })
    )
  })
  it('retries an offline cancellation against the confirmed base even after reload', async () => {
    const active: DraftHead = {
      ...empty,
      status: 'active',
      revision: 3,
      changes: { 'node:n': snap('old').nodes[0]! },
    }
    vi.mocked(apiGet).mockResolvedValue({ success: true, data: active })
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.decide(['node:n'])
    a.write({ ...snap(''), nodes: [] })
    a.stop()
    const b = createPersonalDraft('u', 'm', 'b')
    expect(await b.open(meta)).toEqual([])
    vi.mocked(apiDelete).mockResolvedValue({
      success: true,
      data: { ...empty, status: 'deleted', generation: 'next' },
    })
    await b.flush()
    expect(apiDelete).toHaveBeenCalledWith('/models/m/my-draft?generation=gen&baseRevision=3')
    expect(localStorage.length).toBe(0)
  })
  it('preserves cleanup and edits together when the user continues offline', async () => {
    const active: DraftHead = {
      ...empty,
      status: 'active',
      revision: 3,
      changes: { 'node:n': snap('old').nodes[0]! },
    }
    vi.mocked(apiGet).mockResolvedValue({ success: true, data: active })
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.decide(['node:n'])
    a.write({ ...snap(''), nodes: [] })
    a.stop()
    vi.mocked(apiGet).mockResolvedValueOnce({
      success: false,
      error: { status: 0, message: 'offline' },
    })
    const b = createPersonalDraft('u', 'm', 'b')
    await b.open(meta)
    const next = snap('added')
    next.nodes[0]!.id = 'other'
    b.write(next)
    b.stop()
    const c = createPersonalDraft('u', 'm', 'c')
    const versions = await c.open(meta)
    expect(versions.flatMap(s => s.nodes.map(n => n.name))).toEqual(['added'])
  })
  it('repairs an unresolved child when the restored parent was assigned a permanent ID', async () => {
    const parent = { ...snap('parent').nodes[0]!, _isNew: true }
    const child = { ...snap('child').nodes[0]!, id: 'child', parentNodeId: 'n', _isNew: true }
    const active: DraftHead = {
      ...empty,
      status: 'active',
      revision: 3,
      changes: { 'node:n': parent, 'node:child': child },
    }
    vi.mocked(apiGet).mockResolvedValue({ success: true, data: active })
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.decide(['node:n'])
    a.remap({ nodeIdMap: { n: 'saved' }, linkIdMap: {}, diagramIdMap: {} })
    a.write({ ...snap(''), nodes: [] })
    a.stop()
    const b = createPersonalDraft('u', 'm', 'b')
    const recovered = await b.open(meta)
    expect(recovered[0]?.nodes).toMatchObject([{ id: 'child', parentNodeId: 'saved' }])
    vi.mocked(apiPatch).mockResolvedValue({ success: true, data: { ...active, revision: 4 } })
    await b.flush()
    expect(apiPatch).toHaveBeenCalledWith(
      '/models/m/my-draft',
      expect.objectContaining({
        removeKeys: ['node:n'],
        upserts: { 'node:child': expect.objectContaining({ parentNodeId: 'saved' }) },
      })
    )
    expect(child.parentNodeId).toBe('n')
  })
  it('does not report local success when storage is full and can still sync', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    const storage = localStorage
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('quota')
      },
    })
    try {
      a.write(snap('left'))
      expect(a.status.value).toBe('error')
      vi.mocked(apiPatch).mockResolvedValue({
        success: true,
        data: { ...empty, status: 'active', revision: 1 },
      })
      await a.flush()
      expect(a.status.value).toBe('synced')
    } finally {
      vi.stubGlobal('localStorage', storage)
    }
  })
  it('never rebases a failed cleanup onto a newer edit from another device', async () => {
    const active: DraftHead = {
      ...empty,
      status: 'active',
      revision: 3,
      changes: { 'node:n': snap('old').nodes[0]! },
    }
    vi.mocked(apiGet).mockResolvedValueOnce({ success: true, data: active })
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.decide(['node:n'])
    a.write({ ...snap(''), nodes: [] })
    vi.mocked(apiDelete).mockResolvedValue({
      success: false,
      error: { status: 409, message: 'stale' },
    })
    await a.flush()
    vi.mocked(apiGet).mockResolvedValue({
      success: true,
      data: { ...active, revision: 4, changes: { 'node:n': snap('new').nodes[0]! } },
    })
    const choices = await a.open(meta)
    expect(choices[0]?.nodes[0]?.name).toBe('new')
    await a.flush()
    expect(apiDelete).toHaveBeenCalledTimes(1)
    expect(a.status.value).toBe('conflict')
  })
  it('keeps a partial decision after a 409 if another device changed only the remaining row', async () => {
    const first = snap('first').nodes[0]!
    const other = { ...first, id: 'other', name: 'second' }
    const active: DraftHead = {
      ...empty,
      status: 'active',
      revision: 3,
      changes: { 'node:n': first, 'node:other': other },
    }
    vi.mocked(apiGet).mockResolvedValueOnce({ success: true, data: active })
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.decide(['node:n'])
    a.write({ ...snap(''), nodes: [] })
    vi.mocked(apiPatch).mockResolvedValueOnce({
      success: false,
      error: { status: 409, message: 'stale' },
    })
    await a.flush()
    const latest = { ...other, name: 'changed' }
    vi.mocked(apiGet).mockResolvedValueOnce({
      success: true,
      data: { ...active, revision: 4, changes: { 'node:n': first, 'node:other': latest } },
    })
    const choices = await a.open(meta)
    expect(choices.flatMap(c => c.nodes.map(n => n.name))).toEqual(['changed'])
    vi.mocked(apiPatch).mockResolvedValueOnce({
      success: true,
      data: { ...active, revision: 5, changes: { 'node:other': latest } },
    })
    await a.flush()
    expect(apiPatch).toHaveBeenLastCalledWith('/models/m/my-draft', {
      generation: 'gen',
      baseRevision: 4,
      upserts: {},
      removeKeys: ['node:n'],
    })
    a.stop()
  })
  it('marks old unsent copies separately without uploading them over the new generation', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.write(snap('offline'))
    a.stop()
    vi.mocked(apiGet).mockResolvedValueOnce({
      success: true,
      data: { ...empty, generation: 'next', status: 'deleted' },
    })
    const b = createPersonalDraft('u', 'm', 'b')
    expect(await b.open(meta)).toMatchObject([
      { source: 'local', staleBase: true, nodes: [{ name: 'offline' }] },
    ])
    await b.flush()
    expect(apiPatch).not.toHaveBeenCalled()
    b.stop()
  })
  it('requires confirmation before resending a live outbox after another device deleted the draft', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.write(snap('mine'))
    vi.mocked(apiPatch).mockResolvedValue({
      success: false,
      error: { status: 409, message: 'stale' },
    })
    await a.flush()
    vi.mocked(apiGet).mockResolvedValueOnce({
      success: true,
      data: { ...empty, generation: 'next', status: 'deleted' },
    })
    expect(await a.open(meta)).toMatchObject([{ staleBase: true, nodes: [{ name: 'mine' }] }])
    await a.flush()
    expect(apiPatch).toHaveBeenCalledTimes(1)
    a.stop()
  })
  it('does not hide a conflicting server version after a different decision and a reload', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.write(snap('mine'))
    vi.mocked(apiPatch).mockResolvedValueOnce({
      success: false,
      error: { status: 409, message: 'stale' },
    })
    await a.flush()
    const other = { ...snap('other').nodes[0]!, id: 'other' }
    vi.mocked(apiGet).mockResolvedValue({
      success: true,
      data: {
        ...empty,
        status: 'active',
        revision: 1,
        changes: { 'node:n': snap('theirs').nodes[0]!, 'node:other': other },
      },
    })
    await a.open(meta)
    a.decide(['node:other'])
    a.write(snap('mine'))
    a.stop()
    const b = createPersonalDraft('u', 'm', 'b')
    const choices = await b.open(meta)
    expect(choices.flatMap(c => c.nodes.map(n => n.name)).sort()).toEqual(['mine', 'theirs'])
    b.stop()
  })
  it('does not silently reupload expired copies or retry oversized revisions', async () => {
    const a = createPersonalDraft('u', 'm', 'a')
    await a.open(meta)
    a.write(snap('local'))
    vi.mocked(apiPatch).mockResolvedValue({
      success: false,
      error: { status: 413, message: 'limit' },
    })
    await a.flush()
    await a.flush()
    expect(apiPatch).toHaveBeenCalledTimes(1)
    vi.mocked(apiGet).mockResolvedValue({
      success: true,
      data: { ...empty, status: 'expired', generation: 'next' },
    })
    const b = createPersonalDraft('u', 'm', 'b')
    expect(await b.open(meta)).toHaveLength(1)
    await b.flush()
    expect(apiPatch).toHaveBeenCalledTimes(1)
  })
})
