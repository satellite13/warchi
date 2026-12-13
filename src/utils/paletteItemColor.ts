import type { PaletteIconAttrs } from '@/utils/paletteIcon'

/** Colors that read as "no color" for a palette swatch. */
const BLANK_COLORS = new Set(['transparent', 'white', 'none', ''])

function isBlankColorValue(value: string): boolean {
  const color = value.trim().toLowerCase()
  if (BLANK_COLORS.has(color)) return true
  const hex = color.replace(/^#/, '')
  if (hex.length === 3 || hex.length === 6) {
    const channels =
      hex.length === 3
        ? hex.split('').map(ch => Number.parseInt(ch + ch, 16))
        : [0, 2, 4].map(i => Number.parseInt(hex.slice(i, i + 2), 16))
    if (channels.every(n => Number.isFinite(n) && n >= 250)) return true
  }
  return false
}

export function isBlankPaletteColor(value: string | undefined | null): boolean {
  if (!value) return true
  // rgba(...,0) — fully transparent
  if (/^rgba?\(/.test(value.trim().toLowerCase())) {
    const alpha = value
      .trim()
      .replace(/.*,\s*/, '')
      .replace(')', '')
    if (Number(alpha) === 0) return true
    return false
  }
  return isBlankColorValue(value)
}

/**
 * Representative palette colour for a notation component:
 * the explicit `paletteColor` override (e.g. the role header of a CSL system
 * card), or the diagram style fill when it is not blank (badges, hubs).
 * Legend rows stay neutral: their white fill resolves to the accent fallback.
 * Undefined — caller applies its own fallback (e.g. the accent colour).
 */
export function resolvePaletteItemColor(
  attrs: PaletteIconAttrs | null | undefined
): string | undefined {
  const explicit = attrs?.paletteColor?.trim()
  if (explicit && !isBlankPaletteColor(explicit)) return explicit
  const fill = attrs?.diagramStyle?.fillColor?.trim()
  if (fill && !isBlankPaletteColor(fill)) return fill
  return undefined
}
