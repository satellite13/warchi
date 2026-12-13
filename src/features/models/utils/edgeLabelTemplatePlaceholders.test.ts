import { describe, expect, it } from 'vitest'
import {
  EDGE_CONTROL_POINT_HIT_RADIUS_PX,
  EDGE_LABEL_HIT_RADIUS_PX,
  findEdgeByLabelHit,
  hasEdgeControlPointHit,
  hasEdgeLabelTemplateText,
  installDiagramDblclickCaptureHandlers,
  parseEdgeLabelTemplatePlaceholders,
  resolveEdgeTemplateEditRoute,
  type EdgeControlPointHitTarget,
  type EdgeLabelHitTarget,
} from './edgeLabelTemplatePlaceholders'

describe('parseEdgeLabelTemplatePlaceholders', () => {
  it('collects relation and type keys in order and dedupes them', () => {
    const parsed = parseEdgeLabelTemplatePlaceholders(
      '#{code}/${description} — #{code} / ${owner} / ${description}'
    )
    expect(parsed.relationKeys).toEqual(['description', 'owner'])
    expect(parsed.typeKeys).toEqual(['code'])
    expect(parsed.staticOnly).toBe(false)
  })

  it('excludes the reserved ${name} placeholder from editable keys', () => {
    const parsed = parseEdgeLabelTemplatePlaceholders('${name} (${status})')
    expect(parsed.relationKeys).toEqual(['status'])
    expect(parsed.typeKeys).toEqual([])
  })

  it('treats a ${name}-only template as static', () => {
    const parsed = parseEdgeLabelTemplatePlaceholders('${name}')
    expect(parsed.relationKeys).toEqual([])
    expect(parsed.staticOnly).toBe(true)
  })

  it('treats static text and whitespace-only templates as static', () => {
    expect(parseEdgeLabelTemplatePlaceholders('Static label').staticOnly).toBe(true)
    expect(parseEdgeLabelTemplatePlaceholders('   \n\t ').staticOnly).toBe(true)
    expect(parseEdgeLabelTemplatePlaceholders(undefined).staticOnly).toBe(true)
    expect(parseEdgeLabelTemplatePlaceholders(null).staticOnly).toBe(true)
  })

  it('follows the \\w+ placeholder grammar of labelTemplate.ts', () => {
    // Keys with dashes/spaces are not placeholders per the engine grammar.
    const parsed = parseEdgeLabelTemplatePlaceholders('${with-dash} ${ok_key} #{a b}')
    expect(parsed.relationKeys).toEqual(['ok_key'])
    expect(parsed.typeKeys).toEqual([])
  })

  it('reports empty keys via hasEdgeLabelTemplateText trim semantics', () => {
    expect(hasEdgeLabelTemplateText('  ${x}  ')).toBe(true)
    expect(hasEdgeLabelTemplateText('   ')).toBe(false)
    expect(hasEdgeLabelTemplateText(undefined)).toBe(false)
  })
})

describe('resolveEdgeTemplateEditRoute', () => {
  it('opens the popover when at least one editable ${key} exists', () => {
    const route = resolveEdgeTemplateEditRoute(
      parseEdgeLabelTemplatePlaceholders('${description} (#{code})')
    )
    expect(route.kind).toBe('popover')
  })

  it('routes #-only templates to link selection + properties panel', () => {
    const route = resolveEdgeTemplateEditRoute(parseEdgeLabelTemplatePlaceholders('#{code}'))
    expect(route.kind).toBe('selectLink')
  })

  it('routes static templates to no-op', () => {
    const route = resolveEdgeTemplateEditRoute(parseEdgeLabelTemplatePlaceholders('${name} only'))
    expect(route.kind).toBe('noop')
  })

  it('routes a single editable placeholder to the popover (same as two placeholders)', () => {
    // Owner defect: a one-field template must behave like the multi-field demo case.
    const route = resolveEdgeTemplateEditRoute(parseEdgeLabelTemplatePlaceholders('${description}'))
    expect(route.kind).toBe('popover')
  })

  it('treats a template with a non-latin key as static (engine \\w+ grammar)', () => {
    // `${описание}` is not a placeholder per the shared labelTemplate.ts grammar — the
    // template renders literally and the interceptors must no-op instead of falling
    // through to the papirus visual-label editor.
    const parsed = parseEdgeLabelTemplatePlaceholders('${описание}')
    expect(parsed.relationKeys).toEqual([])
    expect(parsed.staticOnly).toBe(true)
    expect(resolveEdgeTemplateEditRoute(parsed).kind).toBe('noop')
  })
})

function makeEdge(
  id: string,
  labelCenter: { x: number; y: number } | null,
  extra: Partial<EdgeLabelHitTarget> = {}
): EdgeLabelHitTarget {
  return {
    id,
    visible: true,
    label: { text: id },
    getLabelPosition: () => labelCenter,
    ...extra,
  }
}

describe('findEdgeByLabelHit', () => {
  it('returns the closest labeled edge within the screen radius', () => {
    const near = makeEdge('near', { x: 10, y: 0 })
    const farther = makeEdge('farther', { x: 20, y: 0 })
    const hit = findEdgeByLabelHit([farther, near], { x: 12, y: 0 }, 1)
    expect(hit?.id).toBe('near')
  })

  it('scales the hit radius with zoom (28px at zoom 1, 14 world px at zoom 2)', () => {
    const atLimit = makeEdge('at-limit', { x: EDGE_LABEL_HIT_RADIUS_PX - 1, y: 0 })
    const beyond = makeEdge('beyond', { x: EDGE_LABEL_HIT_RADIUS_PX + 5, y: 0 })
    expect(findEdgeByLabelHit([atLimit], { x: 0, y: 0 }, 1)?.id).toBe('at-limit')
    expect(findEdgeByLabelHit([beyond], { x: 0, y: 0 }, 1)).toBeNull()

    const zoomed = makeEdge('zoomed', { x: 14, y: 0 })
    const outside = makeEdge('outside', { x: 14.5, y: 0 })
    expect(findEdgeByLabelHit([zoomed], { x: 0, y: 0 }, 2)?.id).toBe('zoomed')
    expect(findEdgeByLabelHit([outside], { x: 0, y: 0 }, 2)).toBeNull()
  })

  it('ignores invisible, label-less and unpositioned edges', () => {
    const invisible = makeEdge('invisible', { x: 0, y: 0 }, { visible: false })
    const noLabel = makeEdge('no-label', { x: 0, y: 0 }, { label: undefined })
    const noPosition = makeEdge('no-position', null)
    expect(findEdgeByLabelHit([invisible, noLabel, noPosition], { x: 0, y: 0 }, 1)).toBeNull()
  })
})

function makePolylineEdge(
  overrides: Partial<EdgeControlPointHitTarget>
): EdgeControlPointHitTarget {
  return {
    state: 'selected',
    isEditablePolyline: () => true,
    controlPoints: [{ x: 10, y: 10 }],
    ...overrides,
  }
}

describe('hasEdgeControlPointHit', () => {
  it('detects a dblclick on a control point of a selected editable polyline', () => {
    const edge = makePolylineEdge({})
    expect(hasEdgeControlPointHit([edge], { x: 12, y: 8 }, 1)).toBe(true)
  })

  it('scales the radius with zoom (6px at zoom 1, 3 world px at zoom 2)', () => {
    const edge = makePolylineEdge({})
    const atLimit = { x: 10 + EDGE_CONTROL_POINT_HIT_RADIUS_PX - 1, y: 10 }
    const beyond = { x: 10 + EDGE_CONTROL_POINT_HIT_RADIUS_PX + 2, y: 10 }
    expect(hasEdgeControlPointHit([edge], atLimit, 1)).toBe(true)
    expect(hasEdgeControlPointHit([edge], beyond, 1)).toBe(false)
    expect(hasEdgeControlPointHit([edge], { x: 12.5, y: 10 }, 2)).toBe(true)
    expect(hasEdgeControlPointHit([edge], { x: 13.5, y: 10 }, 2)).toBe(false)
  })

  it('ignores non-selected, non-polyline and control-point-less edges', () => {
    const unselected = makePolylineEdge({ state: 'normal' })
    const notPolyline = makePolylineEdge({ isEditablePolyline: () => false })
    const noPoints = makePolylineEdge({ controlPoints: [] })
    const missingPolylineFlag = makePolylineEdge({ isEditablePolyline: undefined })
    const point = { x: 10, y: 10 }
    expect(hasEdgeControlPointHit([unselected], point, 1)).toBe(false)
    expect(hasEdgeControlPointHit([notPolyline], point, 1)).toBe(false)
    expect(hasEdgeControlPointHit([noPoints], point, 1)).toBe(false)
    expect(hasEdgeControlPointHit([missingPolylineFlag], point, 1)).toBe(false)
    expect(hasEdgeControlPointHit([], point, 1)).toBe(false)
  })
})

type FakeMouseHandler = (event: FakeMouseEvent) => void

class FakeMouseEvent {
  stopped = false
  stopImmediatePropagation() {
    this.stopped = true
  }
}

class FakeCanvas {
  private listeners = new Map<string, FakeMouseHandler[]>()

  addEventListener(
    type: string,
    handler: FakeMouseHandler,
    options?: boolean | { capture?: boolean }
  ) {
    const capture = typeof options === 'boolean' ? options : options?.capture
    if (!capture) throw new Error('model canvas interceptors must use capture phase')
    const list = this.listeners.get(type) ?? []
    list.push(handler)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, handler: FakeMouseHandler) {
    const list = this.listeners.get(type) ?? []
    const idx = list.indexOf(handler)
    if (idx >= 0) list.splice(idx, 1)
  }

  dispatch(event: FakeMouseEvent): string[] {
    const called: string[] = []
    for (const handler of this.listeners.get('dblclick') ?? []) {
      handler(event)
      called.push(handler.name || 'anonymous')
      if (event.stopped) break
    }
    return called
  }

  registeredCount(): number {
    return (this.listeners.get('dblclick') ?? []).length
  }
}

describe('installDiagramDblclickCaptureHandlers', () => {
  it('registers node handlers before the edge-template handler in capture phase', () => {
    const canvas = new FakeCanvas()
    const calls: string[] = []
    const openDirectory = () => calls.push('openDirectory')
    const editCompositeField = () => calls.push('editCompositeField')
    const editEdgeTemplateProps = () => calls.push('editEdgeTemplateProps')

    const remove = installDiagramDblclickCaptureHandlers(canvas, {
      openDirectory,
      editCompositeField,
      editEdgeTemplateProps,
    })
    expect(canvas.registeredCount()).toBe(3)

    canvas.dispatch(new FakeMouseEvent())
    expect(calls).toEqual(['openDirectory', 'editCompositeField', 'editEdgeTemplateProps'])

    remove()
    expect(canvas.registeredCount()).toBe(0)
  })

  it('stopImmediatePropagation in an earlier handler blocks the later capture handlers', () => {
    const canvas = new FakeCanvas()
    const calls: string[] = []
    const openDirectory = (event: FakeMouseEvent) => {
      calls.push('openDirectory')
      // Takes the event: the composite and edge-template handlers (and papirus) never see it.
      event.stopImmediatePropagation()
    }
    const editCompositeField = () => calls.push('editCompositeField')
    const editEdgeTemplateProps = () => calls.push('editEdgeTemplateProps')

    installDiagramDblclickCaptureHandlers(canvas, {
      openDirectory,
      editCompositeField,
      editEdgeTemplateProps,
    })

    canvas.dispatch(new FakeMouseEvent())
    expect(calls).toEqual(['openDirectory'])
  })
})
