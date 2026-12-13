import { describe, expect, it } from 'vitest'
import {
  partitionToolbarOverflow,
  tidySeparators,
  type OverflowToolbarButton,
} from './toolbarOverflow'

const btn = (event: string, priority?: number): OverflowToolbarButton => ({
  event,
  overflowPriority: priority,
})

const sep = (event: string): OverflowToolbarButton => ({
  event,
  separator: true,
})

const width = () => 30

describe('partitionToolbarOverflow', () => {
  it('keeps every button when there is enough room', () => {
    const buttons = [btn('undo', 90), sep('s1'), btn('export', 10), btn('save', 100)]
    const result = partitionToolbarOverflow(buttons, 200, width, 30)
    expect(result.overflow).toEqual([])
    expect(result.visible.map(b => b.event)).toEqual(['undo', 's1', 'export', 'save'])
  })

  it('hides the lowest priority actions first and keeps save', () => {
    const buttons = [
      btn('undo', 90),
      sep('s1'),
      btn('export', 10),
      btn('json', 15),
      btn('save', 100),
    ]
    // Full row is 150px; with room for «⋯» only undo+sep+save (120) fit.
    const result = partitionToolbarOverflow(buttons, 120, width, 30)
    expect(result.visible.map(b => b.event)).toContain('save')
    expect(result.visible.map(b => b.event)).toContain('undo')
    expect(result.overflow.map(b => b.event)).toEqual(['export', 'json'])
  })

  it('drops orphan separators after overflow', () => {
    const buttons = [btn('undo', 90), sep('s1'), btn('export', 10), sep('s2'), btn('save', 100)]
    const result = partitionToolbarOverflow(buttons, 120, width, 30)
    expect(result.visible.map(b => b.event)).toEqual(['undo', 's1', 'save'])
    expect(result.overflow.some(b => b.separator)).toBe(false)
  })

  it('counts gaps before separators and More, and keeps earlier peers first', () => {
    const buttons = [btn('a'), btn('b'), sep('s'), btn('save', 100), btn('json', 1)]
    const measure = (button: OverflowToolbarButton) => (button.separator ? 9 : 30)
    // a + separator + save + More + three gaps = 105px
    expect(
      partitionToolbarOverflow(buttons, 105, measure, 30, 2).visible.map(b => b.event)
    ).toEqual(['a', 's', 'save'])
    expect(
      partitionToolbarOverflow(buttons, 104, measure, 30, 2).visible.map(b => b.event)
    ).toEqual(['save'])
  })

  it('returns only overflow actions when the row cannot fit even one keepable button', () => {
    const buttons = [btn('export', 10), btn('save', 100)]
    const result = partitionToolbarOverflow(buttons, 20, width, 30)
    expect(result.visible).toEqual([])
    expect(result.overflow.map(b => b.event)).toEqual(['export', 'save'])
  })
})

describe('tidySeparators', () => {
  it('removes leading, trailing and duplicate separators', () => {
    expect(
      tidySeparators([sep('a'), btn('x'), sep('b'), sep('c'), btn('y'), sep('d')]).map(b => b.event)
    ).toEqual(['x', 'b', 'y'])
  })
})
