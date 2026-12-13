import { describe, expect, it } from 'vitest'
import { anchorAbove } from './floatingPanelAnchor'

describe('anchorAbove', () => {
  it('places the panel above the element with a gap', () => {
    expect(anchorAbove({ x: 100, y: 80 }, 16)).toEqual({ x: 100, y: 64, bottomY: 80 })
  })
})
