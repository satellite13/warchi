/**
 * Pure decision helpers for the model diagram canvas: hover-tooltip text and
 * single-click routing on composite figures. Extracted from
 * ModelDiagramCanvas.vue for unit testing.
 */

export type NodeLabelInfo = {
  /** Resolved visible label text ('' when the label is disabled). */
  label: string
  /** Resolved tooltip text (tooltipTemplate) or undefined. */
  tooltip?: string
}

/**
 * Text for the canvas hover tooltip:
 * - an overflowing hidden label is always revealed (tooltip or label text);
 * - otherwise the tooltip shows only when it adds information beyond the
 *   visible label (e.g. a full status name instead of a short one).
 */
export function resolveCanvasTooltipText(
  info: NodeLabelInfo | undefined,
  hiddenByOverflow: boolean
): string | undefined {
  if (!info) return undefined
  const tooltip = info.tooltip?.trim() ? info.tooltip : undefined
  if (hiddenByOverflow) {
    const text = tooltip || info.label
    return text.trim() ? text : undefined
  }
  if (tooltip && tooltip !== info.label) return tooltip
  return undefined
}

export type CompositeClickRoute = 'field' | 'name' | 'properties'

/**
 * Single click routing on a composite figure: a bound property text opens the
 * inline field editor, the name text (`__name__`) renames the node inline,
 * any other element (shape background) opens the node properties panel.
 */
export function routeCompositeClick(options: {
  boundHit: { isName?: boolean } | null
  nameHit: { isName?: boolean } | null
}): CompositeClickRoute {
  const { boundHit, nameHit } = options
  if (boundHit && !boundHit.isName) return 'field'
  if (nameHit?.isName) return 'name'
  return 'properties'
}
