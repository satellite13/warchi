import { afterEach, describe, expect, it } from 'vitest'
import type { CustomProperty } from '@/domain/attrs/notationAttrs'
import type { EditorDiagram } from '../types'
import {
  forgetPersistedDiagramInstances,
  recordPersistedDiagramInstances,
} from './persistedDiagramInstances'
import {
  collectDiagramTypeSaveWarnings,
  diagramTypeBadgeLabel,
  findDiagramTypeUniqueConflict,
  parseDiagramTypeUniqueConflict,
  toDiagramTypeInfo,
  typePropertiesForType,
  validateDiagramTypesForSave,
  type DiagramTypeInfo,
} from './diagramTypes'

const product: CustomProperty = {
  id: 'p',
  name: 'product',
  type: 'string',
  required: true,
  regex: '^P\\d{4}$',
  min: null,
  max: null,
}
const environment: CustomProperty = {
  id: 'e',
  name: 'environment',
  type: 'enum',
  required: true,
  enumValues: ['prod', 'preprod', 'test', 'dev'],
  min: null,
  max: null,
}

const deployment: DiagramTypeInfo = {
  id: 'dt-deploy',
  name: 'Deployment',
  customProperties: [product, environment],
  uniqueBy: ['product', 'environment'],
}

const diagram = (
  id: string,
  overrides: Partial<EditorDiagram> = {},
  typeProperties?: Record<string, unknown>
): EditorDiagram => ({
  id,
  name: `Diagram ${id}`,
  version: '1.0.0',
  ownerId: 'o',
  modelId: 'm1',
  notationId: 'n1',
  nodeId: null,
  diagramTypeId: 'dt-deploy',
  parsedAttrs: {
    instances: { nodes: [], edges: [] },
    ...(typeProperties ? { typeProperties } : {}),
  },
  ...overrides,
})

const prod718 = { product: 'P0718', environment: 'prod' }

describe('diagramTypes', () => {
  it('toDiagramTypeInfo разбирает attrs и чистит uniqueBy', () => {
    const info = toDiagramTypeInfo({
      id: 'x',
      name: 'X',
      ownerId: 'o',
      attrs: JSON.stringify({
        customProperties: [product, { ...environment, required: false }],
        uniqueBy: ['product', 'environment'],
      }),
    })
    expect(info.uniqueBy).toEqual(['product'])
  })

  it('бейдж: имя типа и значения uniqueBy', () => {
    expect(diagramTypeBadgeLabel(deployment, prod718)).toBe('Deployment · P0718 · prod')
    expect(diagramTypeBadgeLabel(deployment, { product: ' P0718 ' })).toBe('Deployment · P0718')
    expect(diagramTypeBadgeLabel(deployment, undefined)).toBe('Deployment')
  })

  it('typePropertiesForType оставляет ключи схемы и подставляет значения по умолчанию', () => {
    const type: DiagramTypeInfo = {
      ...deployment,
      customProperties: [product, { ...environment, enumDefault: 'dev' }],
    }
    expect(typePropertiesForType({ product: 'P0001', old: 1 }, type)).toEqual({
      product: 'P0001',
      environment: 'dev',
    })
    expect(typePropertiesForType({ product: 'P0001' }, null)).toEqual({})
  })

  describe('findDiagramTypeUniqueConflict', () => {
    it('находит другую диаграмму с теми же значениями', () => {
      const current = diagram('a', { _isNew: true }, prod718)
      const other = diagram('b', {}, { product: 'P0718', environment: ' prod ' })
      expect(
        findDiagramTypeUniqueConflict({
          diagram: current,
          diagrams: [current, other],
          type: deployment,
        })
      ).toEqual({ conflictDiagramId: 'b', conflictDiagramName: 'Diagram b', values: prod718 })
    })

    it('регистр значений учитывается', () => {
      const current = diagram('a', {}, prod718)
      const other = diagram('b', {}, { product: 'p0718', environment: 'prod' })
      expect(
        findDiagramTypeUniqueConflict({ diagram: current, diagrams: [other], type: deployment })
      ).toBeNull()
    })

    it('пропускает удалённые, неподгруженные, другую модель и другой тип', () => {
      const current = diagram('a', {}, prod718)
      const others = [
        diagram('b', { _isDeleted: true }, prod718),
        diagram('c', { _attrsPending: true }, prod718),
        diagram('d', { modelId: 'm2' }, prod718),
        diagram('e', { diagramTypeId: 'other' }, prod718),
      ]
      expect(
        findDiagramTypeUniqueConflict({ diagram: current, diagrams: others, type: deployment })
      ).toBeNull()
    })

    it('версии одной серии не конфликтуют: по seriesId, иначе по имени', () => {
      const current = diagram('a', { seriesId: 's1' }, prod718)
      const sameSeries = diagram('b', { seriesId: 's1', name: 'Другое имя' }, prod718)
      const sameName = diagram('c', { name: 'Diagram a', version: '2.0.0' }, prod718)
      expect(
        findDiagramTypeUniqueConflict({
          diagram: current,
          diagrams: [sameSeries, sameName],
          type: deployment,
        })
      ).toBeNull()

      const otherSeries = diagram('d', { seriesId: 's2', name: 'Diagram a' }, prod718)
      expect(
        findDiagramTypeUniqueConflict({
          diagram: current,
          diagrams: [otherSeries],
          type: deployment,
        })
      ).not.toBeNull()
    })

    it('без uniqueBy или при незаполненном значении конфликта нет', () => {
      const current = diagram('a', {}, { product: 'P0718' })
      const other = diagram('b', {}, { product: 'P0718' })
      expect(
        findDiagramTypeUniqueConflict({ diagram: current, diagrams: [other], type: deployment })
      ).toBeNull()
      expect(
        findDiagramTypeUniqueConflict({
          diagram: diagram('a', {}, prod718),
          diagrams: [diagram('b', {}, prod718)],
          type: { ...deployment, uniqueBy: [] },
        })
      ).toBeNull()
    })
  })

  it('разбирает тело 409 diagram_type_unique_conflict', () => {
    expect(
      parseDiagramTypeUniqueConflict({
        error: 'diagram_type_unique_conflict',
        diagramTypeId: 'dt-deploy',
        values: prod718,
        conflictDiagramId: 'b',
        conflictDiagramName: 'Prod',
      })
    ).toEqual({
      diagramTypeId: 'dt-deploy',
      conflictDiagramId: 'b',
      conflictDiagramName: 'Prod',
      values: prod718,
    })
    expect(parseDiagramTypeUniqueConflict({ error: 'other' })).toBeNull()
  })

  describe('validateDiagramTypesForSave', () => {
    it('без каталога проверка пропускается', () => {
      expect(
        validateDiagramTypesForSave({ diagrams: [diagram('a', { _isNew: true })], types: null })
      ).toBeNull()
    })

    it('проверяет только изменённые диаграммы', () => {
      expect(
        validateDiagramTypesForSave({ diagrams: [diagram('a')], types: [deployment] })
      ).toBeNull()
    })

    it('обязательное свойство', () => {
      expect(
        validateDiagramTypesForSave({
          diagrams: [diagram('a', { _isDirty: true }, { product: 'P0718' })],
          types: [deployment],
        })
      ).toEqual({
        key: 'diagramTypes.validationRequired',
        params: { diagram: 'Diagram a', type: 'Deployment', prop: 'environment' },
      })
    })

    it('тип не найден в каталоге', () => {
      expect(
        validateDiagramTypesForSave({
          diagrams: [diagram('a', { _isDirty: true, diagramTypeId: 'gone' })],
          types: [deployment],
        })?.key
      ).toBe('diagramTypes.validationTypeMissing')
    })

    it('ключи вне схемы у типизированной и нетипизированной диаграммы', () => {
      expect(
        validateDiagramTypesForSave({
          diagrams: [diagram('a', { _isDirty: true }, { ...prod718, extra: 1 })],
          types: [deployment],
        })?.params.keys
      ).toBe('extra')
      expect(
        validateDiagramTypesForSave({
          diagrams: [diagram('a', { _isDirty: true, diagramTypeId: null }, { stale: 1 })],
          types: [deployment],
        })?.key
      ).toBe('diagramTypes.validationOutOfSchema')
    })

    it('конфликт uniqueBy, в том числе между двумя новыми диаграммами', () => {
      expect(
        validateDiagramTypesForSave({
          diagrams: [
            diagram('a', { _isNew: true }, prod718),
            diagram('b', { _isNew: true }, prod718),
          ],
          types: [deployment],
        })
      ).toEqual({
        key: 'diagramTypes.uniqueConflict',
        params: {
          type: 'Deployment',
          values: 'product = P0718, environment = prod',
          diagram: 'Diagram b',
        },
      })
    })
  })

  describe('ограничения типа в предсохранительной проверке', () => {
    const restricted: DiagramTypeInfo = {
      ...deployment,
      notationIds: ['n1'],
      allowedNodeTypeIds: ['nt-node'],
    }
    const elements = {
      nodes: [
        { id: 'n-node', name: 'k8s', nodeTypeId: 'nt-node' },
        { id: 'n-app', name: 'Billing', nodeTypeId: 'nt-app' },
      ],
      links: [],
      nodeTypes: [
        { id: 'nt-node', name: 'Node' },
        { id: 'nt-app', name: 'Application Component' },
      ],
      linkTypes: [],
    }
    const withApp = (overrides: Partial<EditorDiagram>) =>
      diagram(
        'd-r',
        {
          ...overrides,
          parsedAttrs: {
            instances: {
              nodes: [
                { id: 'i-node', modelNodeId: 'n-node', x: 0, y: 0 },
                { id: 'i-app', modelNodeId: 'n-app', x: 0, y: 0 },
              ],
              edges: [],
            },
            typeProperties: prod718,
          },
        },
        prod718
      )

    afterEach(() => forgetPersistedDiagramInstances('d-r'))

    it('нотация не разрешена типом', () => {
      expect(
        validateDiagramTypesForSave({
          diagrams: [diagram('a', { _isDirty: true, notationId: 'bpmn' }, prod718)],
          types: [restricted],
        })?.key
      ).toBe('diagramTypes.validationNotationNotAllowed')
    })

    it('после смены типа лишние экземпляры блокируют сохранение и подсвечиваются', () => {
      recordPersistedDiagramInstances('d-r', {
        nodes: [
          { id: 'i-node', modelNodeId: 'n-node', x: 0, y: 0 },
          { id: 'i-app', modelNodeId: 'n-app', x: 0, y: 0 },
        ],
        edges: [],
      })
      const issue = validateDiagramTypesForSave({
        diagrams: [withApp({ _isDirty: true, _savedDiagramTypeId: null })],
        types: [restricted],
        elements,
      })
      expect(issue).toMatchObject({
        key: 'diagramTypes.validationElementsNotAllowed',
        params: { elements: 'Billing (Application Component)' },
        instanceIds: ['i-app'],
      })
    })

    it('при неизменном типе сохранённые лишние экземпляры дают предупреждение, а не ошибку', () => {
      recordPersistedDiagramInstances('d-r', {
        nodes: [{ id: 'i-app', modelNodeId: 'n-app', x: 0, y: 0 }],
        edges: [],
      })
      const diagrams = [withApp({ _isDirty: true, _savedDiagramTypeId: 'dt-deploy' })]
      expect(validateDiagramTypesForSave({ diagrams, types: [restricted], elements })).toBeNull()
      expect(collectDiagramTypeSaveWarnings({ diagrams, types: [restricted], elements })).toEqual([
        {
          key: 'diagramTypes.warningElementsNotAllowed',
          params: {
            diagram: 'Diagram d-r',
            type: 'Deployment',
            elements: 'Billing (Application Component)',
          },
          instanceIds: ['i-app'],
        },
      ])
    })

    it('при неизменном типе новый лишний экземпляр блокирует сохранение', () => {
      const diagrams = [withApp({ _isDirty: true, _savedDiagramTypeId: 'dt-deploy' })]
      expect(validateDiagramTypesForSave({ diagrams, types: [restricted], elements })?.key).toBe(
        'diagramTypes.validationElementsNotAllowed'
      )
    })
  })
})
