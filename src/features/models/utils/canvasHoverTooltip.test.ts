import { describe, it, expect } from 'vitest'
import { resolveCanvasTooltipText, routeCompositeClick } from './canvasHoverTooltip'

describe('resolveCanvasTooltipText', () => {
  it('reveals a label hidden by overflow, preferring the tooltip text', () => {
    expect(
      resolveCanvasTooltipText({ label: 'Отчётность', tooltip: 'Управленческая отчётность' }, true)
    ).toBe('Управленческая отчётность')
    expect(resolveCanvasTooltipText({ label: 'Отчётность' }, true)).toBe('Отчётность')
  })

  it('returns undefined when nothing is hidden and the tooltip duplicates the label', () => {
    expect(
      resolveCanvasTooltipText({ label: 'Отчётность', tooltip: 'Отчётность' }, false)
    ).toBeUndefined()
    expect(resolveCanvasTooltipText({ label: 'Отчётность' }, false)).toBeUndefined()
  })

  it('shows a tooltip that adds information beyond the visible label', () => {
    expect(
      resolveCanvasTooltipText(
        { label: 'Бухучёт', tooltip: 'Бухгалтерский / налоговый учёт' },
        false
      )
    ).toBe('Бухгалтерский / налоговый учёт')
  })

  it('returns undefined without label info or with empty fallback', () => {
    expect(resolveCanvasTooltipText(undefined, true)).toBeUndefined()
    expect(resolveCanvasTooltipText({ label: '' }, true)).toBeUndefined()
    expect(resolveCanvasTooltipText({ label: '', tooltip: '  ' }, true)).toBeUndefined()
  })
})

describe('routeCompositeClick', () => {
  it('routes a bound property text to the inline field editor', () => {
    expect(routeCompositeClick({ boundHit: { isName: false }, nameHit: null })).toBe('field')
  })

  it('routes the name text to the inline name editor', () => {
    expect(routeCompositeClick({ boundHit: null, nameHit: { isName: true } })).toBe('name')
  })

  it('routes a shape background to the properties panel', () => {
    expect(routeCompositeClick({ boundHit: null, nameHit: null })).toBe('properties')
    expect(routeCompositeClick({ boundHit: { isName: false }, nameHit: { isName: true } })).toBe(
      'field'
    )
  })
})
