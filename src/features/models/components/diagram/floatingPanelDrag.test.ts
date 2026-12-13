import { describe, expect, it } from 'vitest'
import { applyPanelDrag } from './floatingPanelDrag'

describe('applyPanelDrag', () => {
  it('adds the pointer delta to the anchor', () => {
    expect(applyPanelDrag({ x: 10, y: 20 }, { x: 5, y: -4 })).toEqual({ x: 15, y: 16 })
  })
})
