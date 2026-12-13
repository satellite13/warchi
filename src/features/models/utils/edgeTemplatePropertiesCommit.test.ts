import { describe, expect, it } from 'vitest'
import type { DiagramAttrs, ModelLinkAttrs } from '../modelAttrs'
import { commitEdgeTemplatePropertyChanges } from './edgeTemplatePropertiesCommit'

type HistoryCommand = { execute: () => void; undo: () => void }

function makeDiagram(): DiagramAttrs {
  return {
    instances: {
      nodes: [
        {
          id: 'inst-node-1',
          modelNodeId: 'node-1',
          x: 0,
          y: 0,
        },
      ],
      edges: [
        {
          id: 'inst-edge-1',
          modelLinkId: 'link-1',
          sourceInstanceId: 'inst-node-1',
          targetInstanceId: 'inst-node-1',
        },
        {
          id: 'inst-edge-2',
          modelLinkId: 'link-1',
          sourceInstanceId: 'inst-node-1',
          targetInstanceId: 'inst-node-1',
        },
      ],
    },
  }
}

const linkAttrs: ModelLinkAttrs = {
  notationRelations: {},
  relationProperties: {
    n1: {
      r1: {
        legacy: 'keep',
      },
    },
  },
  typeProperties: {},
}

describe('commitEdgeTemplatePropertyChanges', () => {
  it('applies all keys to one edge instance and records a single undo entry', () => {
    const diagram = makeDiagram()
    const history: Array<{ key: string; command: HistoryCommand }> = []
    const dirty: string[] = []

    const changed = commitEdgeTemplatePropertyChanges({
      diagramId: 'diag-1',
      diagram,
      modelLinkId: 'link-1',
      notationId: 'n1',
      relationId: 'r1',
      edgeInstanceId: 'inst-edge-2',
      changes: { description: 'C4 edge', protocol: '2.0', empty: '' },
      linkAttrsFallback: linkAttrs,
      markDiagramDirty: id => dirty.push(id),
      recordDiagramHistory: (key, command) => history.push({ key, command }),
    })

    expect(changed).toBe(true)
    // Single undo entry, keyed like the properties panel.
    expect(history).toHaveLength(1)
    expect(history[0]?.key).toBe('linkScoped:inst-edge-2')

    // Values land in the targeted edge-scoped snapshot (legacy bag materialized on first
    // write); the sibling instance stays untouched.
    const target = diagram.instances.edges.find(item => item.id === 'inst-edge-2')
    const sibling = diagram.instances.edges.find(item => item.id === 'inst-edge-1')
    expect(target?.attrs?.relationProperties?.n1?.r1).toEqual({
      legacy: 'keep',
      description: 'C4 edge',
      protocol: '2.0',
      empty: '',
    })
    expect(target?.attrs?.relationProperties?.n1?.r1?.empty).toBe('')
    expect(Object.keys(target?.attrs?.relationProperties?.n1?.r1 ?? {})).toContain('empty')
    expect(sibling?.attrs?.relationProperties?.n1?.r1?.description).toBeUndefined()
    // Legacy fallback is never mutated.
    expect(linkAttrs.relationProperties.n1?.r1?.legacy).toBe('keep')
    expect(linkAttrs.relationProperties.n1?.r1?.description).toBeUndefined()
    expect(dirty).toEqual(['diag-1'])
  })

  it('undo restores the pre-commit attrs snapshot in one step, execute re-applies it', () => {
    const diagram = makeDiagram()
    const recorded: HistoryCommand[] = []

    commitEdgeTemplatePropertyChanges({
      diagramId: 'diag-1',
      diagram,
      modelLinkId: 'link-1',
      notationId: 'n1',
      relationId: 'r1',
      edgeInstanceId: 'inst-edge-1',
      changes: { status: 'new', owner: 'ops' },
      markDiagramDirty: () => {},
      recordDiagramHistory: (_key, command) => {
        recorded.push(command)
      },
      // Mirrors the panel snapshot applier so execute/undo actually rewrite instance attrs.
      applyEdgeInstanceStyleSnapshot: (_diagramId, edgeId, attrs) => {
        const edge = diagram.instances.edges.find(item => item.id === edgeId)
        if (edge) edge.attrs = attrs ? JSON.parse(JSON.stringify(attrs)) : undefined
      },
    })

    expect(recorded).toHaveLength(1)
    const command = recorded[0]
    if (!command) throw new Error('history entry expected')
    const edge = diagram.instances.edges.find(item => item.id === 'inst-edge-1')
    expect(edge?.attrs?.relationProperties?.n1?.r1?.status).toBe('new')

    command.undo()
    expect(edge?.attrs?.relationProperties?.n1?.r1).toBeUndefined()

    command.execute()
    expect(edge?.attrs?.relationProperties?.n1?.r1?.status).toBe('new')
    expect(edge?.attrs?.relationProperties?.n1?.r1?.owner).toBe('ops')
  })

  it('materializes the legacy bag into the snapshot on first write', () => {
    const diagram = makeDiagram()
    commitEdgeTemplatePropertyChanges({
      diagramId: 'diag-1',
      diagram,
      modelLinkId: 'link-1',
      notationId: 'n1',
      relationId: 'r1',
      edgeInstanceId: 'inst-edge-1',
      changes: { status: 'draft' },
      linkAttrsFallback: linkAttrs,
    })

    const edge = diagram.instances.edges.find(item => item.id === 'inst-edge-1')
    expect(edge?.attrs?.relationProperties?.n1?.r1).toEqual({
      legacy: 'keep',
      status: 'draft',
    })
  })

  it('returns false and records nothing when no value actually changes', () => {
    const diagram = makeDiagram()
    const target = diagram.instances.edges.find(item => item.id === 'inst-edge-1')
    if (target) {
      target.attrs = { relationProperties: { n1: { r1: { status: 'same' } } } }
    }
    let historyCalls = 0

    const changed = commitEdgeTemplatePropertyChanges({
      diagramId: 'diag-1',
      diagram,
      modelLinkId: 'link-1',
      notationId: 'n1',
      relationId: 'r1',
      edgeInstanceId: 'inst-edge-1',
      changes: { status: 'same' },
      recordDiagramHistory: () => {
        historyCalls += 1
      },
    })

    expect(changed).toBe(false)
    expect(historyCalls).toBe(0)
  })

  it('returns false and writes nothing when the passed edgeInstanceId is missing (no sibling fallback)', () => {
    // Stale popover commit (the instance vanished in a live sync): the write must not
    // land on the first sibling edge with the same modelLinkId.
    const diagram = makeDiagram()
    const dirty: string[] = []
    const historyKeys: string[] = []

    const changed = commitEdgeTemplatePropertyChanges({
      diagramId: 'diag-1',
      diagram,
      modelLinkId: 'link-1',
      notationId: 'n1',
      relationId: 'r1',
      edgeInstanceId: 'inst-edge-gone',
      changes: { description: 'leak' },
      linkAttrsFallback: linkAttrs,
      markDiagramDirty: id => dirty.push(id),
      recordDiagramHistory: key => historyKeys.push(key),
    })

    expect(changed).toBe(false)
    expect(dirty).toEqual([])
    expect(historyKeys).toEqual([])
    const sibling = diagram.instances.edges.find(item => item.id === 'inst-edge-1')
    expect(sibling?.attrs?.relationProperties?.n1?.r1?.description).toBeUndefined()
    expect(linkAttrs.relationProperties.n1?.r1?.description).toBeUndefined()
  })

  it('keys history by the resolved edge instance', () => {
    const diagram = makeDiagram()
    const historyKeys: string[] = []

    commitEdgeTemplatePropertyChanges({
      diagramId: 'diag-1',
      diagram,
      modelLinkId: 'link-1',
      notationId: 'n1',
      relationId: 'r1',
      edgeInstanceId: 'inst-edge-2',
      changes: { status: 'resolved-key' },
      recordDiagramHistory: key => historyKeys.push(key),
    })

    expect(historyKeys).toEqual(['linkScoped:inst-edge-2'])
  })
})
