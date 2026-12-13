import { describe, expect, it } from 'vitest'
import { localEditorNodePath } from './localEditorNodePath'

const root = '11111111-1111-4111-8111-111111111111'
const saved = '22222222-2222-4222-8222-222222222222'

describe('localEditorNodePath', () => {
  it('builds a path for an unsaved folder without asking the server', () => {
    const path = localEditorNodePath(
      [
        { id: root, parentNodeId: null },
        { id: 'id_folder', parentNodeId: root, _isNew: true },
      ],
      'id_folder',
      root
    )
    expect(path).toEqual(['id_folder'])
  })

  it('keeps nested unsaved parents and skips the hidden root', () => {
    const path = localEditorNodePath(
      [
        { id: root, parentNodeId: null },
        { id: 'id_parent', parentNodeId: root, _isNew: true },
        { id: 'id_child', parentNodeId: 'id_parent', _isNew: true },
      ],
      'id_child',
      root
    )
    expect(path).toEqual(['id_parent', 'id_child'])
  })

  it('returns null for a saved node so ancestors can be loaded', () => {
    expect(localEditorNodePath([{ id: saved, parentNodeId: root }], saved, root)).toBeNull()
  })
})
