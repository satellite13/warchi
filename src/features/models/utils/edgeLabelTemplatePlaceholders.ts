/**
 * Editing support for edge label templates on model diagrams.
 *
 * The papirus engine opens its own inline label editor on edge double click and
 * writes into the *visual* label (`edge.label.text`), while a templated edge label
 * is rendered from relation/type properties (see `buildModelEdgeDisplayLabel`),
 * so such edits are silently discarded on the next diagram sync. This module
 * lets the model canvas intercept the double click first (capture phase) and
 * route it to a properties popover / link selection instead.
 */

/**
 * Screen-space hit radius (px) for edge label double click.
 *
 * Mirrors the private papirus hit-testing constant —
 * `lmru-papirus/src/core/InteractionManager.ts` (`getEdgeLabelAtPoint`,
 * `maxDistance = 28 / zoom`). Papirus does not export it, so keep in sync
 * manually if the engine changes.
 */
export const EDGE_LABEL_HIT_RADIUS_PX = 28

/**
 * Screen-space hit radius (px) for removing an edge control point by double click.
 *
 * Mirrors the private papirus constant — `lmru-papirus/src/constants.ts`
 * (`EDGE_CONTROL_POINT_RADIUS`); the engine does not re-export it from its package
 * entry, so keep in sync manually if the engine changes.
 */
export const EDGE_CONTROL_POINT_HIT_RADIUS_PX = 6

/** `${name}` is the reserved relation-name placeholder (see `labelTemplate.ts`), not an editable property. */
const RESERVED_RELATION_KEY = 'name'

// Placeholder grammar matches src/domain/attrs/labelTemplate.ts (`\w+` keys).
const RELATION_PLACEHOLDER_RE = /\$\{(\w+)\}/g
const TYPE_PLACEHOLDER_RE = /#\{(\w+)\}/g

export type EdgeLabelTemplatePlaceholders = {
  /** Editable `${key}` relation-property placeholders (deduped, `${name}` excluded). */
  relationKeys: string[]
  /** `#{key}` link-type-property placeholders (edited in the properties panel, deduped). */
  typeKeys: string[]
  /** True when the template has no editable placeholders (static text or only `${name}`). */
  staticOnly: boolean
}

/** Trim semantics identical to `hasEdgeLabelTemplate` in diagramCanvasBuilders: whitespace-only = no template. */
export function hasEdgeLabelTemplateText(template: string | undefined | null): boolean {
  return !!template?.trim()
}

function collectKeys(source: string, re: RegExp, reserved?: string): string[] {
  const keys: string[] = []
  for (const match of source.matchAll(re)) {
    const key = match[1]
    if (!key || key === reserved) continue
    if (keys.includes(key)) continue
    keys.push(key)
  }
  return keys
}

/**
 * Parse the *effective* edge label template (bound relation style merged with
 * the instance `diagramStyle` override) into editable placeholder groups.
 */
export function parseEdgeLabelTemplatePlaceholders(
  template: string | undefined | null
): EdgeLabelTemplatePlaceholders {
  const source = template?.trim() ?? ''
  const relationKeys = collectKeys(source, RELATION_PLACEHOLDER_RE, RESERVED_RELATION_KEY)
  const typeKeys = collectKeys(source, TYPE_PLACEHOLDER_RE)
  return {
    relationKeys,
    typeKeys,
    staticOnly: relationKeys.length === 0 && typeKeys.length === 0,
  }
}

export type EdgeTemplateEditRoute =
  { kind: 'none' } | { kind: 'popover' } | { kind: 'selectLink' } | { kind: 'noop' }

/**
 * Routing decision for a double click on an edge with a label template:
 * - `none` — caller checked no template exists → do not intercept (legacy `attrs.label` editing);
 * - `popover` — at least one editable `${key}` → open the typed properties popover;
 * - `selectLink` — only `#{key}` placeholders → select the link and open the properties panel;
 * - `noop` — static text / only `${name}` → swallow the double click (the visual-label
 *   editor papirus would open is discarded for templated edges anyway).
 */
export function resolveEdgeTemplateEditRoute(
  placeholders: EdgeLabelTemplatePlaceholders
): EdgeTemplateEditRoute {
  if (placeholders.relationKeys.length > 0) return { kind: 'popover' }
  if (placeholders.typeKeys.length > 0) return { kind: 'selectLink' }
  return { kind: 'noop' }
}

export type EdgeLabelHitTarget = {
  id: string
  visible: boolean
  /** Papirus `Edge.label` (`TextLabel | undefined`) — an edge without a label is not hit. */
  label: unknown
  getLabelPosition: () => { x: number; y: number } | null
}

/**
 * Closest visible edge whose label center is within `EDGE_LABEL_HIT_RADIUS_PX / zoom`
 * world units of the point — a mirror of papirus `getEdgeLabelAtPoint`.
 */
export function findEdgeByLabelHit(
  edges: Iterable<EdgeLabelHitTarget>,
  worldPoint: { x: number; y: number },
  zoom: number
): EdgeLabelHitTarget | null {
  const maxDistance = EDGE_LABEL_HIT_RADIUS_PX / Math.max(zoom, 0.0001)
  const maxDistanceSq = maxDistance * maxDistance

  let closest: EdgeLabelHitTarget | null = null
  let closestDistanceSq = Infinity
  for (const edge of edges) {
    if (!edge.visible || !edge.label) continue
    const labelPosition = edge.getLabelPosition()
    if (!labelPosition) continue
    const dx = worldPoint.x - labelPosition.x
    const dy = worldPoint.y - labelPosition.y
    const distanceSq = dx * dx + dy * dy
    if (distanceSq > maxDistanceSq || distanceSq >= closestDistanceSq) continue
    closestDistanceSq = distanceSq
    closest = edge
  }
  return closest
}

/**
 * Structural subset of a papirus `Edge` needed for control-point hit testing
 * (`state`, `controlPoints` and `isEditablePolyline()` are public engine API).
 */
export type EdgeControlPointHitTarget = {
  state?: string
  isEditablePolyline?: () => boolean
  controlPoints?: ReadonlyArray<{ x: number; y: number }> | undefined
}

/**
 * True when the double click targets a control point that papirus would REMOVE:
 * a selected editable-polyline edge with the point within
 * `EDGE_CONTROL_POINT_HIT_RADIUS_PX / zoom` world units — a mirror of papirus
 * `ConnectionManager.handleDoubleClick`. The template interceptors must let such
 * double clicks through so polyline editing keeps working on templated edges.
 */
export function hasEdgeControlPointHit(
  edges: Iterable<EdgeControlPointHitTarget>,
  worldPoint: { x: number; y: number },
  zoom: number
): boolean {
  const maxDistance = EDGE_CONTROL_POINT_HIT_RADIUS_PX / Math.max(zoom, 0.0001)
  const maxDistanceSq = maxDistance * maxDistance

  for (const edge of edges) {
    if (edge.state !== 'selected' || !edge.isEditablePolyline?.()) continue
    const controlPoints = edge.controlPoints
    if (!controlPoints || controlPoints.length === 0) continue
    for (const point of controlPoints) {
      const dx = worldPoint.x - point.x
      const dy = worldPoint.y - point.y
      if (dx * dx + dy * dy <= maxDistanceSq) return true
    }
  }
  return false
}

export type DiagramDblclickHandlers = {
  openDirectory: (event: MouseEvent) => void
  editCompositeField: (event: MouseEvent) => void
  editEdgeTemplateProps: (event: MouseEvent) => void
}

/**
 * Minimal canvas surface used for registration (DOM `addEventListener` accepts
 * `EventListener`-shaped listeners, so the adapter below bridges MouseEvent handlers).
 */
type DblclickRegistrar = {
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: boolean | { capture?: boolean }
  ): void
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: boolean | { capture?: boolean }
  ): void
}

/**
 * Register the model-canvas capture-phase dblclick interceptors on the papirus
 * canvas in the fixed order OpenDirectory → EditCompositeField → EdgeTemplateProps.
 * Papirus attaches its own dblclick listener in the bubble phase (InputHandler),
 * so an interceptor that takes the event must call `stopImmediatePropagation()`
 * — later capture listeners in this order and the engine handler then never see it.
 */
export function installDiagramDblclickCaptureHandlers(
  canvas: DblclickRegistrar,
  handlers: DiagramDblclickHandlers
): () => void {
  const ordered: Array<[string, (event: MouseEvent) => void]> = [
    ['dblclick', handlers.openDirectory],
    ['dblclick', handlers.editCompositeField],
    ['dblclick', handlers.editEdgeTemplateProps],
  ]
  // 'dblclick' listeners always receive a MouseEvent; adapt to the DOM listener shape.
  const listeners = ordered.map(([type, handler]) => ({
    type,
    listener: (event: Event): void => handler(event as MouseEvent),
  }))
  for (const { type, listener } of listeners) {
    canvas.addEventListener(type, listener, true)
  }
  return () => {
    for (const { type, listener } of listeners) {
      canvas.removeEventListener(type, listener, true)
    }
  }
}
