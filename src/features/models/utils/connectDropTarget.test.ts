import { describe, expect, it } from 'vitest'
import { connectDropKind, portAtPoint } from './connectDropTarget'

describe('connectDropKind', () => {
  it('treats an occupied port as a node connection even if papirus also names an edge', () => {
    expect(
      connectDropKind({ toPortId: 'anchor:left:0', toEdgeId: 'edge-1', outlineMode: false })
    ).toBe('node')
  })

  it('keeps a drop onto an edge when there is no port', () => {
    expect(connectDropKind({ toEdgeId: 'edge-1', outlineMode: false })).toBe('edge')
  })

  it('keeps a port drop as a node connection when outline mode is on', () => {
    expect(connectDropKind({ toPortId: 'anchor:left:0', outlineMode: true })).toBe('node')
  })
})

describe('portAtPoint', () => {
  const nodes = [
    {
      id: 'node-b',
      anchors: [{ id: 'left:0', x: 200, y: 100 }],
    },
  ]

  it('returns the port when the drop sits on an occupied anchor', () => {
    expect(portAtPoint({ point: { x: 202, y: 101 }, nodes })).toEqual({
      nodeId: 'node-b',
      portId: 'anchor:left:0',
    })
  })

  it('ignores a drop on the middle of a stroke, away from every port', () => {
    expect(portAtPoint({ point: { x: 140, y: 100 }, nodes })).toBeNull()
  })
})
