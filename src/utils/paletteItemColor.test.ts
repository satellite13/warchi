import { describe, it, expect } from 'vitest'
import { isBlankPaletteColor, resolvePaletteItemColor } from './paletteItemColor'

describe('isBlankPaletteColor', () => {
  it('treats white, transparent and absent values as blank', () => {
    expect(isBlankPaletteColor('#ffffff')).toBe(true)
    expect(isBlankPaletteColor('#FFF')).toBe(true)
    expect(isBlankPaletteColor('white')).toBe(true)
    expect(isBlankPaletteColor('transparent')).toBe(true)
    expect(isBlankPaletteColor('')).toBe(true)
    expect(isBlankPaletteColor(undefined)).toBe(true)
  })

  it('treats fully transparent rgba as blank but keeps opaque light colors', () => {
    expect(isBlankPaletteColor('rgba(255, 255, 255, 0)')).toBe(true)
    expect(isBlankPaletteColor('#E8F5E9')).toBe(false)
    expect(isBlankPaletteColor('#6DB33F')).toBe(false)
  })
})

describe('resolvePaletteItemColor', () => {
  it('prefers the explicit paletteColor over a white style fill', () => {
    expect(
      resolvePaletteItemColor({
        paletteColor: '#6DB33F',
        diagramStyle: { fillColor: '#ffffff' },
      })
    ).toBe('#6DB33F')
  })

  it('falls back to the non-blank style fill (badges)', () => {
    expect(resolvePaletteItemColor({ diagramStyle: { fillColor: '#00B0FF' } })).toBe('#00B0FF')
  })

  it('keeps an explicit white paletteColor ahead of the figure fill', () => {
    expect(
      resolvePaletteItemColor({ paletteColor: '#ffffff', diagramStyle: { fillColor: '#E8F5E9' } })
    ).toBe('#ffffff')
  })

  it('falls back to a non-blank style fill when paletteColor is empty', () => {
    expect(
      resolvePaletteItemColor({ paletteColor: '  ', diagramStyle: { fillColor: '#E8F5E9' } })
    ).toBe('#E8F5E9')
  })

  it('returns undefined for blank fills without paletteColor (legend rows stay accent)', () => {
    expect(resolvePaletteItemColor({ diagramStyle: { fillColor: '#ffffff' } })).toBeUndefined()
    expect(resolvePaletteItemColor({})).toBeUndefined()
  })
})
