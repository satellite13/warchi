import { describe, expect, it } from 'vitest'
import { resolveFloatingStylePanelTarget } from './floatingStylePanelTarget'
import type { DiagramEdgeInstance, DiagramNodeInstance } from '../../modelAttrs'

function makeNode(overrides: Partial<DiagramNodeInstance> = {}): DiagramNodeInstance {
  return {
    id: 'inst-1',
    modelNodeId: 'node-1',
    x: 0,
    y: 0,
    ...overrides,
  } as DiagramNodeInstance
}

function makeEdge(overrides: Partial<DiagramEdgeInstance> = {}): DiagramEdgeInstance {
  return {
    id: 'edge-1',
    modelLinkId: 'link-1',
    sourceInstanceId: 'inst-1',
    targetInstanceId: 'inst-2',
    ...overrides,
  } as DiagramEdgeInstance
}

const isComposite = (instance: DiagramNodeInstance) => instance.attrs?.isComposite === true

describe('resolveFloatingStylePanelTarget', () => {
  it('opens for a single clicked node instance', () => {
    const target = resolveFloatingStylePanelTarget({
      elementIds: ['instance-inst-1'],
      nodeInstances: [makeNode()],
      edgeInstances: [],
      isCompositeInstance: isComposite,
    })
    expect(target).toEqual({
      kind: 'node',
      papElementId: 'instance-inst-1',
      instanceId: 'inst-1',
      modelEntityId: 'node-1',
      clickPoint: null,
    })
  })

  it('opens for a single clicked line', () => {
    const target = resolveFloatingStylePanelTarget({
      elementIds: ['edge-edge-1'],
      nodeInstances: [],
      edgeInstances: [makeEdge()],
      isCompositeInstance: isComposite,
    })
    expect(target).toEqual({
      kind: 'edge',
      papElementId: 'edge-edge-1',
      instanceId: 'edge-1',
      modelEntityId: 'link-1',
      clickPoint: null,
    })
  })

  it('ignores multi-selection and empty selection', () => {
    const nodeInstances = [makeNode(), makeNode({ id: 'inst-2', modelNodeId: 'node-2' })]
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['instance-inst-1', 'instance-inst-2'],
        nodeInstances,
        edgeInstances: [],
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: [],
        nodeInstances,
        edgeInstances: [],
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
  })

  it('ignores unknown instances', () => {
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['instance-missing'],
        nodeInstances: [makeNode()],
        edgeInstances: [makeEdge()],
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['edge-missing'],
        nodeInstances: [makeNode()],
        edgeInstances: [makeEdge()],
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
  })

  it('ignores edge anchors and composite figures', () => {
    const nodeInstances = [
      makeNode({ id: 'anchor-1', attrs: { isEdgeAnchor: true } }),
      makeNode({ id: 'comp-1', attrs: { isComposite: true } }),
    ]
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['instance-anchor-1'],
        nodeInstances,
        edgeInstances: [],
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['instance-comp-1'],
        nodeInstances,
        edgeInstances: [],
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
  })

  it('ignores diagram-only lines and lines without a model link', () => {
    const edgeInstances = [
      makeEdge({ id: 'diagram-only', attrs: { isDiagramOnly: true } }),
      makeEdge({ id: 'no-link', modelLinkId: '' }),
    ]
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['edge-diagram-only'],
        nodeInstances: [],
        edgeInstances,
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
    expect(
      resolveFloatingStylePanelTarget({
        elementIds: ['edge-no-link'],
        nodeInstances: [],
        edgeInstances,
        isCompositeInstance: isComposite,
      })
    ).toBeNull()
  })
})
