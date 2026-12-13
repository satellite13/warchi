import { describe, expect, it } from 'vitest'
import { expandStylePanel } from './expandStylePanel'

describe('expandStylePanel', () => {
  it('opens the collapsed right panel on the style tab', () => {
    expect(expandStylePanel({ rightCollapsed: true, composite: false })).toEqual({
      rightCollapsed: false,
      tab: 'style',
    })
  })

  it('opens the composite style tab for a composite figure', () => {
    expect(expandStylePanel({ rightCollapsed: true, composite: true }).tab).toBe('composite-style')
  })
})
