import { computed, ref } from 'vue'
import { fetchAllPages } from '@/api/fetchAllPages'
import type { DiagramTypeResponse } from '@/types/api'
import { toDiagramTypeInfo, type DiagramTypeInfo } from '../utils/diagramTypes'

/**
 * Каталог типов диаграмм (`/diagram-types`). Не зависит от нотаций модели, поэтому живёт
 * отдельно от каталога модели и грузится один раз на сессию редактора.
 * `null` — каталог не загружен (бэкенд без `/diagram-types` или ошибка): UI типов скрыт,
 * предсохранительная проверка пропускается.
 */
const diagramTypes = ref<DiagramTypeInfo[] | null>(null)
let inFlight: Promise<void> | null = null

export async function loadDiagramTypesCatalog(options?: { force?: boolean }): Promise<void> {
  if (!options?.force && diagramTypes.value !== null) return
  if (inFlight) return inFlight
  inFlight = (async () => {
    try {
      const rows = await fetchAllPages<DiagramTypeResponse>('/diagram-types', undefined, {
        errorLabel: 'diagram-types',
      })
      diagramTypes.value = rows.map(toDiagramTypeInfo)
    } catch {
      // Сохраняем прошлый успешный список; при первой ошибке каталог остаётся null.
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

/** Только для тестов. */
export function setDiagramTypesCatalog(rows: DiagramTypeInfo[] | null): void {
  diagramTypes.value = rows
}

export function findDiagramTypeInfo(id: string | null | undefined): DiagramTypeInfo | null {
  if (!id) return null
  return diagramTypes.value?.find(type => type.id === id) ?? null
}

export function useDiagramTypesCatalog() {
  const diagramTypeList = computed<DiagramTypeInfo[]>(() => diagramTypes.value ?? [])
  const isAvailable = computed(() => diagramTypes.value !== null)
  return {
    diagramTypes,
    diagramTypeList,
    isAvailable,
    load: loadDiagramTypesCatalog,
    findDiagramTypeInfo,
  }
}
