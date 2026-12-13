import { describe, expect, it } from 'vitest'
import {
  dedupeIntegrityInstance,
  realignIntegrityEdge,
  removeIntegrityEdge,
  removeIntegrityNode,
} from './diagramIntegrityRepair'
import type { DiagramAttrs } from '../modelAttrs'

const attrs = (): DiagramAttrs => ({
  instances: {
    nodes: [
      { id: 'n1', modelNodeId: 'A', x: 0, y: 0 },
      { id: 'n2', modelNodeId: 'B', x: 10, y: 0 },
      { id: 'ghost', modelNodeId: 'gone', x: 20, y: 0 },
    ],
    edges: [
      { id: 'e1', modelLinkId: 'L', sourceInstanceId: 'ghost', targetInstanceId: 'n2' },
      { id: 'e2', modelLinkId: 'M', sourceInstanceId: 'n1', targetInstanceId: 'n2' },
    ],
  },
})

describe('diagramIntegrityRepair', () => {
  it('drops a dangling node and edges that touch it', () => {
    const next = removeIntegrityNode(attrs(), 'ghost')
    expect(next.instances.nodes.map(node => node.id)).toEqual(['n1', 'n2'])
    expect(next.instances.edges.map(edge => edge.id)).toEqual(['e2'])
  })

  it('drops a single dangling edge', () => {
    expect(removeIntegrityEdge(attrs(), 'e1').instances.edges.map(edge => edge.id)).toEqual(['e2'])
  })

  it('realigns an edge when both model ends are on the diagram', () => {
    const next = realignIntegrityEdge(attrs(), 'e1', { sourceId: 'A', targetId: 'B' })
    expect(next?.instances.edges[0]).toMatchObject({
      sourceInstanceId: 'n1',
      targetInstanceId: 'n2',
    })
  })

  it('refuses to realign when one end has no instance', () => {
    expect(realignIntegrityEdge(attrs(), 'e1', { sourceId: 'A', targetId: 'missing' })).toBeNull()
  })

  it('keeps one node when the same instance id is stored twice', () => {
    const source = attrs()
    source.instances.nodes.push(
      { id: 'i-dup', modelNodeId: 'A', x: 0, y: 40 },
      { id: 'i-dup', modelNodeId: 'B', x: 30, y: 40 }
    )
    const next = dedupeIntegrityInstance(source, 'i-dup')
    expect(next.instances.nodes.filter(node => node.id === 'i-dup')).toEqual([
      { id: 'i-dup', modelNodeId: 'A', x: 0, y: 40 },
    ])
    expect(source.instances.nodes.filter(node => node.id === 'i-dup')).toHaveLength(2)
  })

  it('removes the realigned edge when the same link is already drawn that way', () => {
    const source = attrs()
    source.instances.edges[0] = {
      id: 'e-swap',
      modelLinkId: 'L',
      sourceInstanceId: 'n2',
      targetInstanceId: 'n1',
    }
    source.instances.edges.push({
      id: 'e-ok',
      modelLinkId: 'L',
      sourceInstanceId: 'n1',
      targetInstanceId: 'n2',
    })
    const next = realignIntegrityEdge(source, 'e-swap', { sourceId: 'A', targetId: 'B' })
    expect(next?.instances.edges.map(edge => edge.id)).toEqual(['e2', 'e-ok'])
  })

  it('drops stale ports so the line can leave the previous shapes', () => {
    const source = attrs()
    source.instances.edges[0]!.attrs = {
      fromPortId: 'anchor:left:0',
      toPortId: 'anchor:right:0',
    }
    const next = realignIntegrityEdge(source, 'e1', { sourceId: 'A', targetId: 'B' })
    expect(next?.instances.edges[0]?.attrs?.fromPortId).toBeUndefined()
    expect(next?.instances.edges[0]?.attrs?.toPortId).toBeUndefined()
    expect(source.instances.edges[0]?.attrs?.fromPortId).toBe('anchor:left:0')
  })

  it('drops stale bends so the line does not keep the old route', () => {
    const source = attrs()
    source.instances.edges[0]!.attrs = {
      controlPoints: [{ x: 1, y: 2 }],
    }
    const next = realignIntegrityEdge(source, 'e1', { sourceId: 'A', targetId: 'B' })
    expect(next?.instances.edges[0]?.attrs?.controlPoints).toBeUndefined()
  })

  it('removes an anchor whose host edge was deleted', () => {
    const source = attrs()
    source.instances.nodes.push({
      id: 'anchor',
      modelNodeId: '',
      x: 0,
      y: 0,
      attrs: { isEdgeAnchor: true, hostEdgeInstanceId: 'e1' },
    })
    const next = removeIntegrityEdge(source, 'e1')
    expect(next.instances.nodes.map(node => node.id)).toEqual(['n1', 'n2', 'ghost'])
  })
})
