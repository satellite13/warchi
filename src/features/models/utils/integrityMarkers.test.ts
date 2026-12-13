import { describe, expect, it } from 'vitest'
import { groupIntegrityMarkers } from './integrityMarkers'

describe('groupIntegrityMarkers', () => {
  it('collapses two issues of one instance into one error marker', () => {
    const markers = groupIntegrityMarkers(
      [
        { code: 'diagramNodeDanglingRef', level: 'error', instanceId: 'i1', message: 'a' },
        { code: 'diagramNodeInvalidModelRef', level: 'warning', instanceId: 'i1', message: 'b' },
      ],
      new Set(['i1'])
    )
    expect(markers).toEqual([
      {
        instanceId: 'i1',
        targetType: 'node',
        level: 'error',
        codes: ['diagramNodeDanglingRef', 'diagramNodeInvalidModelRef'],
      },
    ])
  })

  it('treats an id outside the node set as an edge', () => {
    const markers = groupIntegrityMarkers(
      [{ code: 'diagramLinkDanglingRef', level: 'error', instanceId: 'e1', message: 'a' }],
      new Set(['i1'])
    )
    expect(markers[0]?.targetType).toBe('edge')
  })
})
