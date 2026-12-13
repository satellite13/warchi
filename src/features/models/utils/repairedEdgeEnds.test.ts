import { describe, expect, it } from 'vitest'
import { repairedEndsForSnapshot } from './repairedEdgeEnds'

const repaired = { sourceInstanceId: 'n-new-a', targetInstanceId: 'n-new-b' }
const heldFrom = { nodeId: 'instance-n-new-a' }
const heldTo = { nodeId: 'instance-n-new-b' }

describe('repairedEndsForSnapshot', () => {
  it('keeps the repair while the renderer still shows those bare ends', () => {
    expect(repairedEndsForSnapshot(repaired, heldFrom, heldTo)).toEqual(repaired)
  })

  it('keeps the repair when one end is not attached yet', () => {
    expect(repairedEndsForSnapshot(repaired, undefined, heldTo)).toEqual(repaired)
  })

  it('drops the repair after the user moves an end onto another shape', () => {
    expect(
      repairedEndsForSnapshot(repaired, { nodeId: 'instance-n-other' }, heldTo)
    ).toBeUndefined()
  })

  it('drops the repair when the same shape is grabbed by a port or a contour', () => {
    expect(
      repairedEndsForSnapshot(
        repaired,
        { nodeId: 'instance-n-new-a', portId: 'anchor:left:0' },
        heldTo
      )
    ).toBeUndefined()
    expect(
      repairedEndsForSnapshot(repaired, heldFrom, { nodeId: 'instance-n-new-b', outlineParam: 0.4 })
    ).toBeUndefined()
  })

  it('drops the repair when an end is reattached to a junction', () => {
    expect(repairedEndsForSnapshot(repaired, { nodeId: 'edge-e1' }, heldTo)).toBeUndefined()
  })
})
