export interface ModelSyncConfig {
  autoManaged: boolean
  defaultDiagramNodeId: string | null
}

const NOT_MANAGED: ModelSyncConfig = { autoManaged: false, defaultDiagramNodeId: null }

/**
 * Скоуп sync-флагов модели (`attrs.sync`):
 * `autoManaged` — модель управляется синхронизацией, `defaultDiagramNodeId` —
 * Views-ветка (единственное место для новых диаграмм).
 */
export function parseModelSyncConfig(raw: string | null | undefined): ModelSyncConfig {
  if (!raw) return { ...NOT_MANAGED }
  try {
    const sync = (JSON.parse(raw) as Record<string, unknown>).sync
    if (!sync || typeof sync !== 'object' || Array.isArray(sync)) return { ...NOT_MANAGED }
    const record = sync as Record<string, unknown>
    const viewsId =
      typeof record.defaultDiagramNodeId === 'string' && record.defaultDiagramNodeId.trim()
        ? record.defaultDiagramNodeId
        : null
    return { autoManaged: record.autoManaged === true, defaultDiagramNodeId: viewsId }
  } catch {
    return { ...NOT_MANAGED }
  }
}

/** Папка без диаграмм (`attrs.typeProperties.noDiagrams`): диаграммы туда класть нельзя. */
export function isNoDiagramsAttrs(raw: string | null | undefined): boolean {
  if (!raw) return false
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const props = parsed.typeProperties
    return (
      !!props && typeof props === 'object' && (props as Record<string, unknown>).noDiagrams === true
    )
  } catch {
    return false
  }
}
