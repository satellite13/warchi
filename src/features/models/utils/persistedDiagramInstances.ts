import type { DiagramAttrs } from '../modelAttrs'

/**
 * Реестр инстансов холста, известных серверу (diagramId → id инстансов из
 * последней сохранённой/загруженной с сервера версии attrs).
 *
 * Заполняется в «точках серверной истины»: первичная загрузка attrs,
 * гидратация после includeAttrs=false, успешный save, reload после
 * батч-конфликта, применение diagram_live у зрителя.
 *
 * Нужен, чтобы отличать новый (ещё не сохранённый) экземпляр на холсте от
 * сохранённого, пока сама диаграмма dirty: флага `_isDirty` недостаточно —
 * он выставляется и при перемещении давно сохранённых элементов.
 */
type PersistedInstances = {
  nodeIds: ReadonlySet<string>
  edgeIds: ReadonlySet<string>
}

const persistedByDiagramId = new Map<string, PersistedInstances>()

export function recordPersistedDiagramInstances(
  diagramId: string,
  instances: DiagramAttrs['instances']
): void {
  persistedByDiagramId.set(diagramId, {
    nodeIds: new Set(instances.nodes.map(item => item.id)),
    edgeIds: new Set(instances.edges.map(item => item.id)),
  })
}

export function forgetPersistedDiagramInstances(diagramId: string): void {
  persistedByDiagramId.delete(diagramId)
}

export function isDiagramNodeInstancePersisted(diagramId: string, instanceId: string): boolean {
  return persistedByDiagramId.get(diagramId)?.nodeIds.has(instanceId) ?? false
}

export function isDiagramEdgeInstancePersisted(diagramId: string, instanceId: string): boolean {
  return persistedByDiagramId.get(diagramId)?.edgeIds.has(instanceId) ?? false
}
