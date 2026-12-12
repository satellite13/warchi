import { afterEach, describe, expect, it } from 'vitest'
import type { EditorDiagram } from '../types'
import type { DiagramTypeInfo } from './diagramTypes'
import {
  collectDisallowedInstances,
  diagramTypesForNotation,
  filterPaletteComponentsByNodeTypes,
  formatDisallowedInstances,
  isDiagramTypeChangedSinceSave,
  linkTypeNotAllowedHint,
  nodeTypeNotAllowedHint,
  parseDiagramTypeRestrictionError,
} from './diagramTypeRestrictions'
import {
  forgetPersistedDiagramInstances,
  recordPersistedDiagramInstances,
} from './persistedDiagramInstances'

const deployment: DiagramTypeInfo = {
  id: 'dt',
  name: 'Deployment',
  customProperties: [],
  uniqueBy: [],
  notationIds: ['archimate'],
  allowedNodeTypeIds: ['nt-node', 'nt-artifact'],
  allowedLinkTypeIds: ['lt-assign'],
}

const nodeTypes = [
  { id: 'nt-node', name: 'Node' },
  { id: 'nt-artifact', name: 'Artifact' },
  { id: 'nt-app', name: 'Application Component' },
]
const linkTypes = [
  { id: 'lt-assign', name: 'Assignment' },
  { id: 'lt-flow', name: 'Flow' },
]

describe('diagramTypeRestrictions', () => {
  afterEach(() => forgetPersistedDiagramInstances('d1'))

  it('палитра: только компоненты разрешённых типов нод, без ограничения все', () => {
    const components = [
      { id: 'c1', nodeTypeId: 'nt-node' },
      { id: 'c2', nodeTypeId: 'nt-app' },
    ]
    expect(
      filterPaletteComponentsByNodeTypes(components, deployment.allowedNodeTypeIds).map(c => c.id)
    ).toEqual(['c1'])
    expect(filterPaletteComponentsByNodeTypes(components, null)).toHaveLength(2)
    expect(filterPaletteComponentsByNodeTypes(components, [])).toHaveLength(2)
  })

  it('окно создания: типы, разрешённые для нотации; пустой notationIds подходит любой', () => {
    const free: DiagramTypeInfo = { ...deployment, id: 'free', notationIds: [] }
    expect(diagramTypesForNotation([deployment, free], 'archimate').map(t => t.id)).toEqual([
      'dt',
      'free',
    ])
    expect(diagramTypesForNotation([deployment, free], 'bpmn').map(t => t.id)).toEqual(['free'])
  })

  it('подсказка при отказе: тип элемента и список разрешённых', () => {
    expect(nodeTypeNotAllowedHint({ type: deployment, nodeTypeId: 'nt-app', nodeTypes })).toEqual({
      key: 'diagramTypes.nodeTypeNotAllowed',
      params: { nodeType: 'Application Component', type: 'Deployment', allowed: 'Node, Artifact' },
    })
    expect(
      nodeTypeNotAllowedHint({ type: deployment, nodeTypeId: 'nt-node', nodeTypes })
    ).toBeNull()
    expect(nodeTypeNotAllowedHint({ type: null, nodeTypeId: 'nt-app', nodeTypes })).toBeNull()
    expect(
      linkTypeNotAllowedHint({ type: deployment, linkTypeId: 'lt-flow', linkTypes })?.params
    ).toEqual({ linkType: 'Flow', type: 'Deployment', allowed: 'Assignment' })
  })

  it('находит лишние экземпляры и отмечает сохранённые; заметки не трогает', () => {
    const diagram: Pick<EditorDiagram, 'id' | 'parsedAttrs'> = {
      id: 'd1',
      parsedAttrs: {
        instances: {
          nodes: [
            { id: 'i-node', modelNodeId: 'n-node', x: 0, y: 0 },
            { id: 'i-app-old', modelNodeId: 'n-app', x: 0, y: 0 },
            { id: 'i-app-new', modelNodeId: 'n-app', x: 0, y: 0 },
            {
              id: 'i-note',
              modelNodeId: '__diagram-note__:i-note',
              x: 0,
              y: 0,
              attrs: { isNote: true },
            },
            { id: 'i-unloaded', modelNodeId: 'n-unknown', x: 0, y: 0 },
          ],
          edges: [
            {
              id: 'e-flow',
              modelLinkId: 'l-flow',
              sourceInstanceId: 'i-node',
              targetInstanceId: 'i-app-old',
            },
          ],
        },
      },
    }
    recordPersistedDiagramInstances('d1', {
      nodes: [diagram.parsedAttrs.instances.nodes[1]!],
      edges: [],
    })
    const result = collectDisallowedInstances({
      diagram,
      type: deployment,
      nodes: [
        { id: 'n-node', name: 'k8s', nodeTypeId: 'nt-node' },
        { id: 'n-app', name: 'Billing', nodeTypeId: 'nt-app' },
      ],
      links: [{ id: 'l-flow', linkTypeId: 'lt-flow', sourceId: 'n-node', targetId: 'n-app' }],
      nodeTypes,
      linkTypes,
    })
    expect(result.map(item => [item.instanceId, item.persisted])).toEqual([
      ['i-app-old', true],
      ['i-app-new', false],
      ['e-flow', false],
    ])
    expect(formatDisallowedInstances(result)).toBe(
      'Billing (Application Component), Billing (Application Component), k8s → Billing (Flow)'
    )
  })

  it('без списков ограничений лишних экземпляров нет', () => {
    expect(
      collectDisallowedInstances({
        diagram: {
          id: 'd1',
          parsedAttrs: {
            instances: { nodes: [{ id: 'i', modelNodeId: 'n', x: 0, y: 0 }], edges: [] },
          },
        },
        type: { ...deployment, allowedNodeTypeIds: [], allowedLinkTypeIds: [] },
        nodes: [{ id: 'n', name: 'N', nodeTypeId: 'nt-app' }],
        links: [],
        nodeTypes,
        linkTypes,
      })
    ).toEqual([])
  })

  it('тип сменён с последнего сохранения', () => {
    expect(isDiagramTypeChangedSinceSave({ _isNew: true, diagramTypeId: null })).toBe(true)
    expect(isDiagramTypeChangedSinceSave({ diagramTypeId: 'dt', _savedDiagramTypeId: null })).toBe(
      true
    )
    expect(isDiagramTypeChangedSinceSave({ diagramTypeId: 'dt', _savedDiagramTypeId: 'dt' })).toBe(
      false
    )
    expect(isDiagramTypeChangedSinceSave({ diagramTypeId: 'dt' })).toBe(false)
  })

  it('разбирает 400 diagram_type_element_not_allowed и notation_not_allowed', () => {
    expect(
      parseDiagramTypeRestrictionError({
        error: 'diagram_type_element_not_allowed',
        nodes: [{ id: 'n1', name: 'Billing', nodeTypeName: 'Application Component' }],
        links: [{ id: 'l1', name: '', linkTypeName: 'Flow' }],
      })
    ).toEqual({
      error: 'diagram_type_element_not_allowed',
      elements: 'Billing (Application Component), l1 (Flow)',
    })
    expect(
      parseDiagramTypeRestrictionError({ error: 'diagram_type_notation_not_allowed' })
    ).toEqual({ error: 'diagram_type_notation_not_allowed' })
    expect(parseDiagramTypeRestrictionError({ error: 'other' })).toBeNull()
  })
})
