import { describe, expect, it } from 'vitest'

import type { DiagramAttrs } from '../modelAttrs'
import {
  applyEditablePolylineControlPointChangesToDiagram,
  applyEdgeLabelLayoutChangesToDiagram,
  applyNodeAndEditablePolylineChangesToDiagram,
  applyRenderedEdgeEndpointsToDiagram,
  buildPointerUpRendererSnapshot,
  canvasPointerMoved,
  persistHistoryRendererLayout,
  seedEditablePolylineControlPoints,
} from './diagramCanvasSync'

describe('diagramCanvasSync', () => {
  it('atomically applies node positions and editable polyline control points', () => {
    const diagram: DiagramAttrs = {
      instances: {
        nodes: [{ id: 'inst-1', modelNodeId: 'node-1', x: 10, y: 20, width: 120, height: 60 }],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: {
              controlPoints: [{ x: 100, y: 100 }],
            },
          },
        ],
      },
    }

    const nodeRefs = new Map([['instance-inst-1', { instanceId: 'inst-1' }]])
    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])

    const result = applyNodeAndEditablePolylineChangesToDiagram(
      diagram,
      ['instance-inst-1'],
      nodeRefs,
      edgeRefs,
      () => ({ x: 210, y: 320, width: 180, height: 90 }),
      () => ({ type: 'editable-polyline', controlPoints: [{ x: 310, y: 410 }] })
    )

    expect(result).toEqual({ nodeChanged: true, controlPointsChanged: true })
    expect(diagram.instances.nodes[0]).toMatchObject({ x: 210, y: 320, width: 180, height: 90 })
    expect(diagram.instances.edges[0]?.attrs).toMatchObject({
      controlPoints: [{ x: 310, y: 410 }],
      diagramStyle: { edgeType: 'editable-polyline' },
    })
  })

  it('removes stale controlPoints when editable polyline has none', () => {
    const diagram: DiagramAttrs = {
      instances: {
        nodes: [],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: {
              controlPoints: [{ x: 100, y: 100 }],
            },
          },
        ],
      },
    }

    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])
    const changed = applyEditablePolylineControlPointChangesToDiagram(diagram, edgeRefs, () => ({
      type: 'editable-polyline',
      controlPoints: [],
    }))

    expect(changed).toBe(true)
    expect(diagram.instances.edges[0]?.attrs).toEqual({
      diagramStyle: { edgeType: 'editable-polyline' },
    })
  })

  it('persists label layout into diagramStyle', () => {
    const diagram: DiagramAttrs = {
      instances: {
        nodes: [],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: {
              diagramStyle: { edgeLabelOffset: 0, edgeLabelPosition: 0.5 },
            },
          },
        ],
      },
    }

    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])
    const changed = applyEdgeLabelLayoutChangesToDiagram(diagram, edgeRefs, () => ({
      type: 'polyline',
      labelPosition: 0.25,
      labelOffset: 18,
    }))

    expect(changed).toBe(true)
    expect(diagram.instances.edges[0]?.attrs).toMatchObject({
      diagramStyle: { edgeLabelPosition: 0.25, edgeLabelOffset: 18 },
    })
  })

  it('does not dirty diagram when papirus only reports default label layout', () => {
    const diagram: DiagramAttrs = {
      instances: {
        nodes: [],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
          },
        ],
      },
    }

    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])
    const changed = applyEdgeLabelLayoutChangesToDiagram(diagram, edgeRefs, () => ({
      type: 'polyline',
      labelPosition: 0.5,
      labelOffset: 0,
    }))

    expect(changed).toBe(false)
    expect(diagram.instances.edges[0]?.attrs).toBeUndefined()
  })

  it('persists non-default label layout even when attrs had none', () => {
    const diagram: DiagramAttrs = {
      instances: {
        nodes: [],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
          },
        ],
      },
    }

    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])
    const changed = applyEdgeLabelLayoutChangesToDiagram(diagram, edgeRefs, () => ({
      type: 'polyline',
      labelPosition: 0.25,
      labelOffset: 18,
    }))

    expect(changed).toBe(true)
    expect(diagram.instances.edges[0]?.attrs).toMatchObject({
      diagramStyle: { edgeLabelPosition: 0.25, edgeLabelOffset: 18 },
    })
  })

  it('persists undone node positions and control points in one snapshot', () => {
    const source: DiagramAttrs = {
      instances: {
        nodes: [{ id: 'inst-1', modelNodeId: 'node-1', x: 210, y: 320, width: 120, height: 60 }],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: {
              controlPoints: [{ x: 310, y: 410 }],
            },
          },
        ],
      },
    }

    const nodeRefs = new Map([['instance-inst-1', { instanceId: 'inst-1' }]])
    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])

    const result = persistHistoryRendererLayout({
      source,
      papNodeIds: ['instance-inst-1'],
      nodeIdToInstance: nodeRefs,
      edgeIdToInstance: edgeRefs,
      getNodeByPapId: () => ({ x: 10, y: 20, width: 120, height: 60 }),
      getEdgeByPapId: () => ({
        type: 'editable-polyline',
        controlPoints: [{ x: 100, y: 100 }],
      }),
    })

    expect(result.changed).toBe(true)
    expect(result.next.instances.nodes[0]).toMatchObject({ x: 10, y: 20 })
    expect(result.next.instances.edges[0]?.attrs).toMatchObject({
      controlPoints: [{ x: 100, y: 100 }],
      diagramStyle: { edgeType: 'editable-polyline' },
    })
    expect(source.instances.nodes[0]?.x).toBe(210)
    expect(source.instances.edges[0]?.attrs).toMatchObject({
      controlPoints: [{ x: 310, y: 410 }],
    })
  })

  it('replaces a stale locked port with the outline the renderer just committed', () => {
    const diagram: DiagramAttrs = {
      instances: {
        nodes: [],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: {
              fromPortId: 'anchor:left',
              toPortId: 'anchor:right',
              toOutlineParam: 0.1,
            },
          },
        ],
      },
    }
    const edgeRefs = new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]])

    const changed = applyRenderedEdgeEndpointsToDiagram(diagram, edgeRefs, () => ({
      from: { nodeId: 'instance-inst-1', portId: 'anchor:left' },
      to: { nodeId: 'instance-inst-2', outlineParam: 0.42 },
    }))

    expect(changed).toBe(true)
    expect(diagram.instances.edges[0]?.attrs?.fromPortId).toBe('anchor:left')
    expect(diagram.instances.edges[0]?.attrs?.toPortId).toBeUndefined()
    expect(diagram.instances.edges[0]?.attrs?.toOutlineParam).toBe(0.42)
  })

  it('copies routed polyline bends into an editable polyline that has none stored', () => {
    expect(
      seedEditablePolylineControlPoints({
        stored: [],
        existingType: 'polyline',
        nextType: 'editable-polyline',
        renderedPath: [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 20 },
          { x: 80, y: 20 },
        ],
      })
    ).toEqual([
      { x: 40, y: 0 },
      { x: 40, y: 20 },
    ])
  })

  it('does not treat renderer drift as a pointer-up edit', () => {
    const source: DiagramAttrs = {
      instances: {
        nodes: [
          {
            id: 'note-1',
            modelNodeId: 'model-note-1',
            x: 10,
            y: 20,
            width: 80,
            height: 40,
            attrs: { isNote: true, noteText: 'stored' },
          },
        ],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: { fromPortId: 'anchor:left', toPortId: 'anchor:right' },
          },
        ],
      },
    }

    const result = buildPointerUpRendererSnapshot({
      source,
      edgeIdToInstance: new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]]),
      getEdgeByPapId: () => ({
        type: 'polyline',
        labelPosition: 0.5,
        labelOffset: 0,
        from: { nodeId: 'instance-inst-1', portId: 'anchor:left' },
        to: { nodeId: 'instance-inst-2', portId: 'anchor:right' },
      }),
    })

    expect(result.changed).toBe(false)
    expect(result.next.instances.nodes[0]?.width).toBe(80)
    expect(result.next.instances.nodes[0]?.attrs?.noteText).toBe('stored')
    expect(result.next.instances.edges[0]?.attrs?.label).toBeUndefined()
  })

  it('still persists an endpoint change on pointer-up', () => {
    const source: DiagramAttrs = {
      instances: {
        nodes: [],
        edges: [
          {
            id: 'edge-inst-1',
            modelLinkId: 'link-1',
            sourceInstanceId: 'inst-1',
            targetInstanceId: 'inst-2',
            attrs: { fromPortId: 'anchor:left' },
          },
        ],
      },
    }

    const result = buildPointerUpRendererSnapshot({
      source,
      edgeIdToInstance: new Map([['edge-edge-inst-1', { edgeId: 'edge-inst-1' }]]),
      getEdgeByPapId: () => ({
        from: { nodeId: 'instance-inst-1', outlineParam: 0.2 },
        to: { nodeId: 'instance-inst-2', portId: 'anchor:right' },
      }),
    })

    expect(result.changed).toBe(true)
    expect(result.next.instances.edges[0]?.attrs?.fromOutlineParam).toBe(0.2)
    expect(result.next.instances.edges[0]?.attrs?.fromPortId).toBeUndefined()
  })

  it('treats a stationary canvas click as no pointer movement', () => {
    expect(canvasPointerMoved({ x: 10, y: 20 }, { x: 12, y: 21 })).toBe(false)
    expect(canvasPointerMoved({ x: 10, y: 20 }, { x: 16, y: 20 })).toBe(true)
    expect(canvasPointerMoved(null, { x: 16, y: 20 })).toBe(false)
  })

  it('leaves stored editable bends untouched', () => {
    const stored = [{ x: 5, y: 5 }]
    expect(
      seedEditablePolylineControlPoints({
        stored,
        existingType: 'editable-polyline',
        nextType: 'editable-polyline',
        renderedPath: [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 80, y: 0 },
        ],
      })
    ).toBe(stored)
  })
})
