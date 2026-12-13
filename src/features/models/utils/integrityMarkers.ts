import type { DiagramIssue } from '@/features/models-validation/types'

export type IntegrityMarker = {
  instanceId: string
  targetType: 'node' | 'edge'
  level: 'error' | 'warning'
  codes: string[]
}

export function groupIntegrityMarkers(
  issues: DiagramIssue[],
  nodeInstanceIds: ReadonlySet<string>
): IntegrityMarker[] {
  const byId = new Map<string, { codes: string[]; level: 'error' | 'warning' }>()
  for (const issue of issues) {
    if (!issue.instanceId) continue
    const current = byId.get(issue.instanceId) ?? { codes: [], level: 'warning' as const }
    current.codes.push(issue.code)
    if (issue.level === 'error') current.level = 'error'
    byId.set(issue.instanceId, current)
  }
  return [...byId.entries()].map(([instanceId, value]) => ({
    instanceId,
    targetType: nodeInstanceIds.has(instanceId) ? 'node' : 'edge',
    level: value.level,
    codes: value.codes,
  }))
}
