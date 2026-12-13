import { ref, type Ref } from 'vue'
import { fetchValidationReport } from '@/features/models-validation/api'
import type { DiagramIssue } from '@/features/models-validation/types'

export function useDiagramIntegrityHighlight(options: {
  modelId: Ref<string>
  diagramId: Ref<string | null>
  enabled: Ref<boolean>
  focusInstanceId: Ref<string | null>
}) {
  const issues = ref<DiagramIssue[]>([])
  let requestSeq = 0

  async function load(): Promise<void> {
    const seq = ++requestSeq
    if (!options.enabled.value) {
      issues.value = []
      return
    }
    const modelId = options.modelId.value
    const diagramId = options.diagramId.value
    if (!modelId || !diagramId) {
      issues.value = []
      return
    }
    const result = await fetchValidationReport(modelId)
    if (seq !== requestSeq) return
    if (!options.enabled.value || options.diagramId.value !== diagramId) return
    if (!result.success) {
      issues.value = []
      return
    }
    const group = result.data.diagramIssues?.find(item => item.diagramId === diagramId)
    issues.value = (group?.issues ?? []).filter(issue => Boolean(issue.instanceId))
  }

  function clear(): void {
    requestSeq += 1
    issues.value = []
  }

  return { issues, load, clear, focusInstanceId: options.focusInstanceId }
}
